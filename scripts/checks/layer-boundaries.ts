/**
 * The layering rule of the framework, read from the BUILT output so it measures what a consumer
 * installs: the kernel is isomorphic (no React, no react-admin) and the React bindings never reach
 * react-admin; the foreign host, remote, ipc and wire folders of `ardor` import no redux, no
 * react-admin, no IGNIS kernel (components and metadata live in the main entry only) and nothing
 * outside their allowed folders (host and remote may import React); `admin`
 * is not checked here. `make purity` answers "is it browser-pure";
 * this answers "is it in the right layer".
 *
 * The entry rules follow each published entry's relative imports through `dist`, without a
 * bundler, because tree shaking hides a barrel that re-exports a heavy package: a consumer whose
 * tooling does not shake (a dev server, a test runner) still loads every file the entry reaches.
 * Exit 1 when any violation is found, naming the entry, the file and the specifier.
 *
 * Usage: bun scripts/checks/layer-boundaries.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const REPO = resolve(import.meta.dir, '..', '..');

const IMPORT_PATTERN =
  /^\s*(?:import|export)\s[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/gm;

export interface ILayerRule {
  label: string;
  directory: string;
  /** Specifier prefixes a layer must never import. A bare name also forbids its sub-paths. */
  forbidden: string[];
  /** When set, a relative specifier must resolve inside one of these directories (relative to the package dist). */
  relativeRoots?: string[];
}

const BROWSER_FORBIDDEN = [
  'react',
  'react-dom',
  'react-redux',
  '@reduxjs/toolkit',
  'ra-core',
  'react-admin',
  'ra-i18n-polyglot',
];

const ARDOR_FORBIDDEN = [
  ...BROWSER_FORBIDDEN.filter((name) => {
    return name !== 'react' && name !== 'react-dom';
  }),
  '@venizia/ardor-kernel',
  '@venizia/ardor-react',
  '@venizia/ardor-admin',
  '@venizia/ignis-kernel',
];

export const LAYER_RULES: ILayerRule[] = [
  { label: 'kernel', directory: 'packages/kernel/dist', forbidden: BROWSER_FORBIDDEN },
  {
    label: 'react',
    directory: 'packages/react/dist',
    forbidden: ['ra-core', 'react-admin', 'ra-i18n-polyglot'],
  },
  {
    label: 'ardor/host',
    directory: 'packages/ardor/dist/host',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: [
      'packages/ardor/dist/host',
      'packages/ardor/dist/ipc',
      'packages/ardor/dist/wire',
    ],
  },
  {
    label: 'ardor/remote',
    directory: 'packages/ardor/dist/remote',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: [
      'packages/ardor/dist/remote',
      'packages/ardor/dist/ipc',
      'packages/ardor/dist/wire',
    ],
  },
  {
    label: 'ardor/wire',
    directory: 'packages/ardor/dist/wire',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: ['packages/ardor/dist/wire', 'packages/ardor/dist/ipc'],
  },
  {
    label: 'ardor/ipc',
    directory: 'packages/ardor/dist/ipc',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: ['packages/ardor/dist/ipc', 'packages/ardor/dist/wire'],
  },
];

const listJavaScript = (directory: string): string[] => {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);

    if (statSync(path).isDirectory()) {
      return listJavaScript(path);
    }

    return name.endsWith('.js') ? [path] : [];
  });
};

const isForbidden = (opts: { specifier: string; forbidden: string[] }): boolean => {
  return opts.forbidden.some(
    (name) => opts.specifier === name || opts.specifier.startsWith(`${name}/`),
  );
};

const isOutside = (opts: { file: string; specifier: string; roots: string[] }): boolean => {
  if (!opts.specifier.startsWith('.')) {
    return false;
  }

  const target = resolve(dirname(opts.file), opts.specifier);

  return !opts.roots.some((root) => target === root || target.startsWith(`${root}${sep}`));
};

/** Violation lines for one built file; `file` is absolute, `repo` is the repository root. */
export const findViolations = (opts: {
  repo: string;
  file: string;
  text: string;
  rule: ILayerRule;
}): string[] => {
  const { repo, file, text, rule } = opts;
  const roots = rule.relativeRoots?.map((root) => resolve(repo, root));
  const found: string[] = [];

  for (const match of text.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2] ?? match[3] ?? '';
    const reached =
      isForbidden({ specifier, forbidden: rule.forbidden }) ||
      (roots !== undefined && isOutside({ file, specifier, roots }));

    if (reached) {
      found.push(`${relative(repo, file)} imports '${specifier}' - forbidden in ${rule.label}`);
    }
  }

  return found;
};

/** One published entry: its name as a consumer imports it and its built file, relative to the repository. */
export interface IEntry {
  label: string;
  file: string;
}

/** The packages a group of entries must not carry. */
export interface IEntryRule {
  label: string;
  entries: IEntry[];
  /** Specifier prefixes no file reachable from these entries may import. A bare name also forbids its sub-paths. */
  forbidden: string[];
}

const UI_STACK = ['ra-core', 'ra-i18n-polyglot', 'react-router-dom', '@tanstack/react-query'];

/** What each published entry must not carry, in any file its relative imports reach. */
export const ENTRY_RULES: IEntryRule[] = [
  {
    label: 'kernel',
    entries: [
      { label: 'kernel .', file: 'packages/kernel/dist/index.js' },
      { label: 'kernel ./repository', file: 'packages/kernel/dist/repositories/index.js' },
      { label: 'kernel ./testing', file: 'packages/kernel/dist/testing/index.js' },
    ],
    forbidden: ['react', 'react-dom', 'react-redux', '@reduxjs/toolkit', ...UI_STACK],
  },
  {
    label: 'react',
    entries: [{ label: 'react .', file: 'packages/react/dist/index.js' }],
    forbidden: [...UI_STACK, '@venizia/ardor-admin'],
  },
  {
    label: 'ardor/host+remote',
    entries: [
      { label: 'ardor ./host', file: 'packages/ardor/dist/host/index.js' },
      { label: 'ardor ./remote', file: 'packages/ardor/dist/remote/index.js' },
    ],
    forbidden: [
      '@venizia/ignis-kernel',
      '@venizia/ignis-boot',
      '@venizia/ignis-connectors',
      'react-redux',
      '@reduxjs/toolkit',
      'ra-core',
      'ra-i18n-polyglot',
      'react-router-dom',
      '@tanstack/react-query',
      '@venizia/ardor-kernel',
      '@venizia/ardor-react',
      '@venizia/ardor-admin',
    ],
  },
];

const readModule = (opts: {
  target: string;
  read: (path: string) => string | undefined;
}): { path: string; text: string } | undefined => {
  const candidates = [opts.target, `${opts.target}.js`, join(opts.target, 'index.js')];

  for (const path of candidates) {
    const text = opts.read(path);

    if (text !== undefined) {
      return { path, text };
    }
  }

  return undefined;
};

/**
 * Violation lines for one entry: walks every file its relative imports reach and reports each
 * bare specifier the rule forbids, or a relative import that resolves to no file. `read` returns a
 * file's text by absolute path, or `undefined` when there is none.
 */
export const findEntryViolations = (opts: {
  repo: string;
  entry: IEntry;
  rule: IEntryRule;
  read: (path: string) => string | undefined;
}): string[] => {
  const { repo, entry, rule, read } = opts;
  const found: string[] = [];
  const visited = new Set<string>();
  const pending = [resolve(repo, entry.file)];

  while (pending.length > 0) {
    const target = pending.pop() ?? '';

    if (visited.has(target)) {
      continue;
    }

    visited.add(target);
    const loaded = readModule({ target, read });

    if (loaded === undefined) {
      found.push(`${entry.label}: ${relative(repo, target)} is imported but cannot be read`);
      continue;
    }

    if (loaded.path !== target && visited.has(loaded.path)) {
      continue;
    }

    visited.add(loaded.path);

    for (const match of loaded.text.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1] ?? match[2] ?? match[3] ?? '';

      if (specifier.startsWith('.')) {
        pending.push(resolve(dirname(loaded.path), specifier));
        continue;
      }

      if (isForbidden({ specifier, forbidden: rule.forbidden })) {
        found.push(
          `${entry.label}: ${relative(repo, loaded.path)} imports '${specifier}' - forbidden in ${rule.label}`,
        );
      }
    }
  }

  return found;
};

const readIfPresent = (path: string): string | undefined => {
  if (!existsSync(path) || statSync(path).isDirectory()) {
    return undefined;
  }

  return readFileSync(path, 'utf8');
};

if (import.meta.main) {
  const violations: string[] = [];

  for (const rule of LAYER_RULES) {
    const files = listJavaScript(resolve(REPO, rule.directory));

    for (const file of files) {
      const text = readFileSync(file, 'utf8');

      violations.push(...findViolations({ repo: REPO, file, text, rule }));
    }
  }

  for (const rule of ENTRY_RULES) {
    for (const entry of rule.entries) {
      violations.push(...findEntryViolations({ repo: REPO, entry, rule, read: readIfPresent }));
    }
  }

  if (violations.length > 0) {
    console.error(
      `layer-boundaries: ${violations.length} violation(s)\n  ${violations.join('\n  ')}`,
    );
    process.exit(1);
  }

  console.log(
    `layer-boundaries OK - ${LAYER_RULES.map((rule) => rule.label).join(', ')} import nothing from a higher layer; ${ENTRY_RULES.map((rule) => rule.label).join(', ')} entries carry no forbidden package`,
  );
}
