/**
 * The layering rule of the framework, read from the BUILT output so it measures what a consumer
 * installs: the kernel is isomorphic (no React, no react-admin) and the React bindings never reach
 * react-admin; the foreign host, remote, ipc and wire folders of `ardor` import no redux, no
 * react-admin, no IGNIS kernel (components and metadata live in the main entry only) and nothing
 * outside their allowed folders (host and remote may import React); `admin`
 * is not checked here. `make purity` answers "is it browser-pure";
 * this answers "is it in the right layer". Exit 1 on the first violation, with file and specifier.
 *
 * Usage: bun scripts/checks/layer-boundaries.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const REPO = resolve(import.meta.dir, '..', '..');

const IMPORT_PATTERN = /^\s*(?:import|export)\s[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'/gm;

export interface ILayerRule {
  label: string;
  directory: string;
  /** Specifier prefixes a layer must never import. A bare name also forbids its sub-paths. */
  forbidden: string[];
  /** When set, a relative specifier must resolve inside one of these directories (relative to the package dist). */
  relativeRoots?: string[];
  /** Folders under `directory` that a more specific rule checks instead (relative to the repository). */
  skip?: string[];
}

const BROWSER_FORBIDDEN = [
  'react',
  'react-dom',
  'react-redux',
  '@reduxjs/toolkit',
  'ra-core',
  'react-admin',
  'ra-i18n-polyglot',
  'react-router-dom',
  '@tanstack/react-query',
];

const ARDOR_FORBIDDEN = [
  ...BROWSER_FORBIDDEN.filter((name) => {
    return name !== 'react' && name !== 'react-dom';
  }),
  '@venizia/ardor-kernel',
  '@venizia/ardor-react',
  '@venizia/ardor-admin',
  '@venizia/ignis-kernel',
  '@venizia/ignis-boot',
  '@venizia/ignis-connectors',
];

/** A layer that must run where React is not loaded: the host needs React, nothing else here does. */
const ARDOR_NO_REACT = [...ARDOR_FORBIDDEN, 'react', 'react-dom'];

export const LAYER_RULES: ILayerRule[] = [
  { label: 'kernel', directory: 'packages/kernel/dist', forbidden: BROWSER_FORBIDDEN },
  {
    label: 'react',
    directory: 'packages/react/dist',
    forbidden: [
      'ra-core',
      'react-admin',
      'ra-i18n-polyglot',
      'react-router-dom',
      '@tanstack/react-query',
      '@venizia/ardor-admin',
    ],
  },
  {
    label: 'ardor/host',
    directory: 'packages/ardor/dist/foreign/host',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: [
      'packages/ardor/dist/foreign/host',
      'packages/ardor/dist/foreign/ipc',
      'packages/ardor/dist/foreign/wire',
    ],
  },
  {
    label: 'ardor/federation',
    directory: 'packages/ardor/dist/foreign/federation',
    forbidden: ARDOR_NO_REACT,
    relativeRoots: ['packages/ardor/dist/foreign/federation', 'packages/ardor/dist/foreign/wire'],
  },
  {
    label: 'ardor/frame',
    directory: 'packages/ardor/dist/foreign/frame',
    forbidden: ARDOR_NO_REACT,
    relativeRoots: [
      'packages/ardor/dist/foreign/frame',
      'packages/ardor/dist/foreign/ipc',
      'packages/ardor/dist/foreign/wire',
    ],
  },
  {
    label: 'ardor/remote',
    directory: 'packages/ardor/dist/foreign/remote',
    forbidden: ARDOR_NO_REACT,
    relativeRoots: [
      'packages/ardor/dist/foreign/remote',
      'packages/ardor/dist/foreign/ipc',
      'packages/ardor/dist/foreign/wire',
    ],
    skip: ['packages/ardor/dist/foreign/remote/react'],
  },
  {
    label: 'ardor/remote/react',
    directory: 'packages/ardor/dist/foreign/remote/react',
    forbidden: ARDOR_FORBIDDEN,
    relativeRoots: [
      'packages/ardor/dist/foreign/remote',
      'packages/ardor/dist/foreign/ipc',
      'packages/ardor/dist/foreign/wire',
    ],
  },
  {
    label: 'ardor/wire',
    directory: 'packages/ardor/dist/foreign/wire',
    forbidden: ARDOR_NO_REACT,
    relativeRoots: ['packages/ardor/dist/foreign/wire', 'packages/ardor/dist/foreign/ipc'],
  },
  {
    label: 'ardor/ipc',
    directory: 'packages/ardor/dist/foreign/ipc',
    forbidden: ARDOR_NO_REACT,
    relativeRoots: ['packages/ardor/dist/foreign/ipc', 'packages/ardor/dist/foreign/wire'],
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

const SELF_PREFIX = '#src/';

/** The built package folder that holds `file`: the part of its path up to `dist`. */
const distRootOf = (file: string): string | undefined => {
  const marker = `${sep}dist${sep}`;
  const at = file.lastIndexOf(marker);

  return at < 0 ? undefined : file.slice(0, at + marker.length - 1);
};

const isOutside = (opts: { file: string; specifier: string; roots: string[] }): boolean => {
  const isSelf = opts.specifier.startsWith(SELF_PREFIX);

  if (!opts.specifier.startsWith('.') && !isSelf) {
    return false;
  }

  // `dist/package.json` maps `#src/x` to `dist/x.js`, so a built file keeps the prefix.
  const distRoot = distRootOf(opts.file);
  const target =
    isSelf && distRoot !== undefined
      ? resolve(distRoot, opts.specifier.slice(SELF_PREFIX.length))
      : resolve(dirname(opts.file), opts.specifier);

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
    const specifier = match[1] ?? match[2] ?? '';
    const reached =
      isForbidden({ specifier, forbidden: rule.forbidden }) ||
      (roots !== undefined && isOutside({ file, specifier, roots }));

    if (reached) {
      found.push(`${relative(repo, file)} imports '${specifier}' - forbidden in ${rule.label}`);
    }
  }

  return found;
};

if (import.meta.main) {
  const violations: string[] = [];

  for (const rule of LAYER_RULES) {
    const skipped = (rule.skip ?? []).map((folder) => resolve(REPO, folder));
    const files = listJavaScript(resolve(REPO, rule.directory)).filter((file) => {
      return !skipped.some((folder) => file.startsWith(`${folder}${sep}`));
    });

    for (const file of files) {
      const text = readFileSync(file, 'utf8');

      violations.push(...findViolations({ repo: REPO, file, text, rule }));
    }
  }

  if (violations.length > 0) {
    console.error(
      `layer-boundaries: ${violations.length} violation(s)\n  ${violations.join('\n  ')}`,
    );
    process.exit(1);
  }

  console.log(
    `layer-boundaries OK - ${LAYER_RULES.map((rule) => rule.label).join(', ')} import nothing from a higher layer`,
  );
}
