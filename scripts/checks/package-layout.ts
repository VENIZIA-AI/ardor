/**
 * The package layout rule: each `packages/<pkg>/src/` is grouped by domain. For every package in
 * `MIGRATED` it fails, naming the rule and the path, on
 * L1 a top-level folder outside the package's allowlist,
 * L2 a catch-all folder anywhere under `src/` (folders under `__tests__` excepted),
 * L3 a file whose name starts with its folder's name plus `-` (tests included),
 * L4 a folder named like its package.
 * `vulcan check layout` (`make layout-check`) keeps mixed folders, plural suffixes and long files.
 *
 * Usage: bun scripts/checks/package-layout.ts
 */
import { resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..', '..');

const PATH_PATTERN = /^packages\/([^/]+)\/src\/(.+)$/;

const TESTS_FOLDER = '__tests__';

/** The packages the rules apply to. Each layout slice adds its package; slice 6 removes the list. */
export const MIGRATED: string[] = [];

/** The folders allowed directly under each package's `src/`, besides `__tests__`. */
export const TOP_LEVEL: Record<string, string[]> = {
  kernel: [
    'application',
    'artifact',
    'auth',
    'browser',
    'network',
    'common',
    'repository',
    'testing',
  ],
  react: ['application', 'injection', 'redux', 'viewport', 'browser', 'editing'],
  admin: ['application', 'auth', 'data', 'error', 'feature', 'i18n', 'common'],
  ardor: ['namespace', 'codemod', 'foreign', 'vite', 'repository', 'testing'],
};

/** Folder names that hold code by kind instead of by domain. */
export const CATCH_ALL: string[] = [
  'utilities',
  'utils',
  'helpers',
  'hooks',
  'services',
  'providers',
  'components',
  'misc',
  'shared',
  'lib',
];

const folderViolations = (opts: { pkg: string; folders: string[] }): string[] => {
  const { pkg, folders } = opts;
  const allowed = TOP_LEVEL[pkg] ?? [];
  const found: string[] = [];
  const base = `packages/${pkg}/src`;
  const top = folders[0];

  if (top !== undefined && top !== TESTS_FOLDER && !allowed.includes(top)) {
    found.push(`L1 ${base}/${top}/ - not in the ${pkg} top-level list`);
  }

  const testsAt = folders.indexOf(TESTS_FOLDER);
  const scanned = testsAt === -1 ? folders : folders.slice(0, testsAt);

  scanned.forEach((name, index) => {
    if (CATCH_ALL.includes(name)) {
      found.push(`L2 ${base}/${folders.slice(0, index + 1).join('/')}/ - catch-all folder`);
    }
  });

  folders.forEach((name, index) => {
    if (name === pkg) {
      found.push(`L4 ${base}/${folders.slice(0, index + 1).join('/')}/ - named like its package`);
    }
  });

  return found;
};

/**
 * Violation lines for a list of repository-relative file paths (as `git ls-files` prints them).
 * Paths outside `packages/<pkg>/src/` and packages not in `migrated` are skipped.
 */
export const findLayoutViolations = (opts: { files: string[]; migrated?: string[] }): string[] => {
  const migrated = opts.migrated ?? MIGRATED;
  const found = new Set<string>();

  for (const file of opts.files) {
    const match = PATH_PATTERN.exec(file);
    const pkg = match?.[1] ?? '';
    const rest = match?.[2] ?? '';

    if (!migrated.includes(pkg)) {
      continue;
    }

    const segments = rest.split('/');
    const name = segments.pop() ?? '';
    const parent = segments.at(-1);

    folderViolations({ pkg, folders: segments }).forEach((line) => {
      found.add(line);
    });

    if (parent !== undefined && name.startsWith(`${parent}-`)) {
      found.add(`L3 ${file} - repeats its folder name '${parent}'`);
    }
  }

  return [...found];
};

if (import.meta.main) {
  const listed = Bun.spawnSync(['git', 'ls-files', 'packages'], { cwd: REPO });

  if (listed.exitCode !== 0) {
    console.error(`package-layout: git ls-files failed\n${listed.stderr.toString()}`);
    process.exit(1);
  }

  const files = listed.stdout.toString().split('\n').filter(Boolean);
  const violations = findLayoutViolations({ files });

  if (violations.length > 0) {
    console.error(
      `package-layout: ${violations.length} violation(s)\n  ${violations.join('\n  ')}`,
    );
    process.exit(1);
  }

  console.log(`package-layout OK - checked: ${MIGRATED.join(', ') || 'none yet'}`);
}
