/**
 * Every fenced ```ts / ```tsx block in content/ is compiled against the BUILT packages. A snippet
 * that names an export ARDOR does not have, or calls it with the wrong shape, fails the build - a
 * docs page is a claim about the API, and this is what makes the claim checkable.
 *
 * A dated changelog file is history: it names the API of its day, so its fences are not read.
 *
 * A fence with `file=contracts.ts` in its info string is written under that name, so a later fence of the
 * same page can import it as `./contracts`.
 *
 * Fences opt out with an info string of `ts no-check` (a deliberately partial fragment) and the
 * block is still counted, so the report shows how much of the site is verified.
 *
 * Usage: bun scripts/check-snippets.mts   (from docs/wiki; exit 1 on the first failing snippet)
 */
import { Glob } from 'bun';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  isClassDeclaration,
  isEnumDeclaration,
  isFunctionDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isVariableStatement,
} from 'typescript/ast';
import { API } from 'typescript/async';
import { makeScratch } from '../../../scripts/scratch';

const WIKI = resolve(import.meta.dir, '..');

const REPO = resolve(WIKI, '..', '..');

const CONTENT = join(WIKI, 'content');

/** `changelogs/<YYYY-MM-DD>-<slug>.md`. The version folders are not dated and stay checked. */
const DATED_CHANGELOG = /^changelogs\/\d{4}-\d{2}-\d{2}-[^/]*\.md$/;

const FENCE = /^```(tsx|typescript|ts)([^\n]*)\n([\s\S]*?)^```/gm;

/**
 * Ambient names a snippet may use without declaring - a docs fragment is not a module. Each one is
 * injected only when the snippet mentions it and does not declare it itself.
 */
const AMBIENT: Record<string, string> = {
  store:
    "import type { Store as PreludeStore } from '@reduxjs/toolkit';\ndeclare const store: PreludeStore;",
  Spinner:
    "import type { ReactNode as PreludeSpinnerNode } from 'react';\ndeclare const Spinner: () => PreludeSpinnerNode;",
  ProductList:
    "import type { ReactNode as PreludeListNode } from 'react';\ndeclare const ProductList: () => PreludeListNode;",
  PricingService: 'declare class PricingService {\n  quote(): Promise<number>;\n}',
  messages: 'declare const messages: { app: { products: { title: string; empty: string } } };',
  Application:
    "import type { BaseArdorApplication as PreludeApplication } from '@venizia/ardor';\ndeclare const Application: new () => PreludeApplication;",
  container:
    "import type { Container as PreludeContainer } from '@venizia/ignis-inversion';\ndeclare const container: PreludeContainer;",
};

const preludeFor = (code: string): string => {
  const lines = Object.entries(AMBIENT)
    .filter(([name]) => {
      return new RegExp(`\\b${name}\\b`).test(code);
    })
    .filter(([name]) => {
      return !new RegExp(`\\b(class|const|let|function|interface|type|enum)\\s+${name}\\b`).test(
        code,
      );
    })
    .map(([, declaration]) => {
      return declaration;
    });

  return `${lines.join('\n')}\nexport {};\n`;
};

type TSnippet = {
  file: string;
  line: number;
  code: string;
  lang: string;
  noCheck: boolean;
  name: string | undefined;
};

const unclosed: string[] = [];

const collect = async (): Promise<TSnippet[]> => {
  const snippets: TSnippet[] = [];

  const files = new Glob('**/*.md').scan(CONTENT);

  for await (const file of files) {
    if (DATED_CHANGELOG.test(file)) {
      continue;
    }

    const text = await Bun.file(join(CONTENT, file)).text();

    if ((text.match(/^```/gm) ?? []).length % 2 !== 0) {
      unclosed.push(file);
    }

    const matches = text.matchAll(FENCE);

    for (const match of matches) {
      const line = text.slice(0, match.index).split('\n').length;
      snippets.push({
        file,
        line,
        lang:
          match[1] === 'tsx' ||
          /<[A-Za-z][\w.]*(\s[^<>]*)?>[\s\S]*?<\/[A-Za-z][\w.]*>|<[A-Za-z][\w.]*(\s[^<>]*)?\/>|return \(\s*</.test(
            match[3]!,
          )
            ? 'tsx'
            : 'ts',
        noCheck: /\bno-check\b/.test(match[2] ?? ''),
        name: /\bfile=([\w./-]+)/.exec(match[2] ?? '')?.[1],
        code: match[3]!,
      });
    }
  }

  return snippets;
};

const snippets = await collect();

if (unclosed.length > 0) {
  console.error(
    `snippet check FAILED - odd number of code fences, so one is never closed:\n  ${unclosed.join('\n  ')}`,
  );
  process.exit(1);
}

/**
 * `no-check` exists for excerpts a reader cannot run: a fragment with `...`, or a declaration body
 * shown for reading. Runnable code marked `no-check` is a page dodging the gate.
 */
const isExcerpt = async (opts: { api: API; code: string }): Promise<boolean> => {
  const { api, code } = opts;
  const trimmed = code.trim();

  if (/(^|\n)\s*\/\/\s*\.\.\.|\.\.\.\s*(\n|$)|\.\.\.\s*\}/.test(trimmed)) {
    return true;
  }

  // A declaration excerpt, decided by the parser rather than by a regex: every statement is a
  // type, an interface, a class or a variable/function signature with no body and no initializer.
  const { sourceFile: source } = await api.createSourceFile('excerpt.ts', trimmed);

  return source.statements.every((statement) => {
    if (
      isInterfaceDeclaration(statement) ||
      isTypeAliasDeclaration(statement) ||
      isEnumDeclaration(statement)
    ) {
      return true;
    }

    if (isClassDeclaration(statement)) {
      return statement.members.every((member) => {
        return !('body' in member) || member.body === undefined;
      });
    }

    if (isFunctionDeclaration(statement)) {
      return statement.body === undefined;
    }

    if (isVariableStatement(statement)) {
      return statement.declarationList.declarations.every((declaration) => {
        return declaration.type !== undefined && declaration.initializer === undefined;
      });
    }

    return false;
  });
};

const excerptApi = new API({ cwd: REPO });

const abused: TSnippet[] = [];

try {
  for (const snippet of snippets) {
    if (!snippet.noCheck) {
      continue;
    }

    const isExcerptCode = await isExcerpt({ api: excerptApi, code: snippet.code });

    if (!isExcerptCode) {
      abused.push(snippet);
    }
  }
} finally {
  await excerptApi.close();
}

if (abused.length > 0) {
  console.error(
    `snippet check FAILED - ${abused.length} runnable snippet(s) marked no-check (only excerpts with \`...\` or declaration bodies may opt out):\n  ${abused
      .map((snippet) => {
        return `${snippet.file}:${snippet.line}`;
      })
      .join('\n  ')}`,
  );
  process.exit(1);
}

const checked = snippets.filter((snippet) => {
  return !snippet.noCheck;
});

const dir = makeScratch({ prefix: 'ardor-docs-snippets-' });

// removed on every exit, so a crash or a failing snippet leaves nothing in .agents/local/tmp
process.on('exit', () => {
  return rmSync(dir, { recursive: true, force: true });
});

// third-party types resolve from the admin package, which depends on everything the docs show
Bun.spawnSync(['ln', '-s', join(REPO, 'packages/admin/node_modules'), join(dir, 'node_modules')]);

const compilerOptions = {
  target: 'esnext',
  module: 'esnext',
  moduleResolution: 'bundler',
  jsx: 'react-jsx',
  lib: ['esnext', 'dom', 'dom.iterable'],
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  types: [],
  // resolve the framework the way a consumer does: through the built packages. Every published
  // sub-path needs its own entry - `paths` does not read an `exports` map, so a page citing one
  // would fail with TS2307 while the import resolves perfectly at runtime.
  paths: {
    '@venizia/ardor': [join(REPO, 'packages/ardor/dist/index.d.ts')],
    '@module-federation/vite': [
      join(REPO, 'docs/wiki/node_modules/@module-federation/vite/lib/index.d.ts'),
    ],
    '@venizia/ardor/federation': [join(REPO, 'packages/ardor/dist/foreign/federation/index.d.ts')],
    '@venizia/ardor/frame': [join(REPO, 'packages/ardor/dist/foreign/frame/index.d.ts')],
    '@venizia/ardor/host': [join(REPO, 'packages/ardor/dist/foreign/host/index.d.ts')],
    '@venizia/ardor/remote': [join(REPO, 'packages/ardor/dist/foreign/remote/index.d.ts')],
    '@venizia/ardor/remote/tunnel': [
      join(REPO, 'packages/ardor/dist/foreign/remote/tunnel/index.d.ts'),
    ],
    '@venizia/ardor/tunnel': [join(REPO, 'packages/ardor/dist/foreign/tunnel/index.d.ts')],
    '@venizia/ardor/remote/react': [
      join(REPO, 'packages/ardor/dist/foreign/remote/react/index.d.ts'),
    ],
    '@venizia/ardor/repository': [join(REPO, 'packages/ardor/dist/repository/index.d.ts')],
    '@venizia/ardor/testing': [join(REPO, 'packages/ardor/dist/testing/index.d.ts')],
    '@venizia/ardor/vite': [join(REPO, 'packages/ardor/dist/vite/index.d.ts')],
    '@venizia/ignis-boot/auto': [
      join(REPO, 'examples/5-mins-qs/node_modules/@venizia/ignis-boot/dist/esm/bun/auto.d.ts'),
    ],
    vite: [join(REPO, 'packages/ardor/node_modules/vite/dist/node/index.d.ts')],
    zod: [join(REPO, 'docs/wiki/node_modules/zod')],
    'bun:test': [
      join(realpathSync(join(REPO, 'node_modules/@types/bun')), '../../bun-types/test.d.ts'),
    ],
    '@venizia/ardor-kernel': [join(REPO, 'packages/kernel/dist/index.d.ts')],
    '@venizia/ardor-kernel/repository': [join(REPO, 'packages/kernel/dist/repository/index.d.ts')],
    '@venizia/ardor-react': [join(REPO, 'packages/react/dist/index.d.ts')],
    '@venizia/ardor-admin': [join(REPO, 'packages/admin/dist/index.d.ts')],
  },
  typeRoots: [join(REPO, 'packages/admin/node_modules/@types')],
};

// One program per PAGE. A `declare module` augmentation is global to its program, so compiling every
// page together would let one page's augmentation change what another page's snippet accepts.
const byPage = new Map<string, TSnippet[]>();

for (const snippet of checked) {
  byPage.set(snippet.file, [...(byPage.get(snippet.file) ?? []), snippet]);
}

const problems: string[] = [];

const TSC = join(REPO, 'node_modules/.bin/tsc');

const DIAGNOSTIC = /^(.+?)\((\d+),\d+\): error TS(\d+): (.*)$/;

for (const [page, pageSnippets] of byPage) {
  const files = pageSnippets.map((snippet, index) => {
    const name = join(
      dir,
      page.replace(/[/.]/g, '_'),
      snippet.name ?? `snippet-${index}.${snippet.lang}`,
    );
    mkdirSync(dirname(name), { recursive: true });
    writeFileSync(name, `${preludeFor(snippet.code)}\n${snippet.code}`);

    return { name, snippet };
  });

  const project = join(dir, page.replace(/[/.]/g, '_'), 'tsconfig.json');
  writeFileSync(
    project,
    JSON.stringify({
      compilerOptions,
      files: files.map((file) => {
        return file.name;
      }),
    }),
  );

  const run = Bun.spawnSync([TSC, '-p', project, '--pretty', 'false'], { cwd: dir });
  const output = `${run.stdout.toString()}\n${run.stderr.toString()}`;
  const lines = output.split('\n');
  const before = problems.length;

  for (const line of lines) {
    const found = DIAGNOSTIC.exec(line);

    if (!found && /error TS/.test(line)) {
      problems.push(`${page}: ${line}`);
    }

    if (!found) {
      continue;
    }

    const [, fileName = '', lineNumber = '0', code = '', message = ''] = found;
    const owner = files.find((entry) => {
      return entry.name === resolve(dir, fileName);
    });
    const preludeLines = owner ? preludeFor(owner.snippet.code).split('\n').length : 0;
    const pageLine = owner
      ? owner.snippet.line + Number(lineNumber) - preludeLines
      : Number(lineNumber);
    problems.push(`${page}:${pageLine} error TS${code}: ${message}`);
  }

  // A compiler that died, was killed or is missing prints no diagnostic: that page did not pass.
  if (run.exitCode !== 0 && problems.length === before) {
    problems.push(
      `${page}: tsc exited ${run.exitCode} with no diagnostic: ${output.trim().slice(0, 300)}`,
    );
  }
}

if (problems.length > 0) {
  console.error(`snippet check FAILED - ${problems.length} error(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

console.log(
  `snippets OK - ${checked.length} checked, ${snippets.length - checked.length} marked no-check, across ${byPage.size} pages (one program per page)`,
);

export {};
