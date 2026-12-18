import { spawnSync } from 'node:child_process';
import { lstatSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', '.git']);
const SOURCE_PATTERN = /\.(?:ts|tsx|mts|cts)$/;
const DECLARATION_PATTERN = /\.d\.(?:ts|mts|cts)$/;

/**
 * The source files a codemod may touch. Inside a git repository the list comes from git, so a
 * `.gitignore`d folder (a worktree, a build output) is never entered; outside git the walk skips
 * `node_modules`, `dist`, `build` and every dot-directory.
 */
export class CodemodFiles {
  static isSource(opts: { name: string }): boolean {
    return SOURCE_PATTERN.test(opts.name) && !DECLARATION_PATTERN.test(opts.name);
  }

  /** Every source file under `target`; a file target is returned as it is. A symlink or a file that is not a source file is never returned. */
  static collect(opts: { target: string }): string[] {
    const { target } = opts;

    // Read without following a link: a symlink is never a file to write, whatever it points to.
    if (lstatSync(target).isFile()) {
      return CodemodFiles.isSource({ name: target }) ? [target] : [];
    }

    if (!statSync(target).isDirectory()) {
      return [];
    }

    return CodemodFiles.fromGit({ target }) ?? CodemodFiles.fromWalk({ target });
  }

  /** Tracked files plus untracked files git does not ignore; `undefined` outside a repository. */
  private static fromGit(opts: { target: string }): string[] | undefined {
    const { target } = opts;
    // Not a git repository, or no git: the caller walks the folder instead.
    const output = CodemodFiles.git({
      cwd: target,
      args: ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    });

    if (output === undefined) {
      return undefined;
    }

    return output
      .split('\0')
      .filter((path) => {
        return path !== '' && CodemodFiles.isSource({ name: path });
      })
      .filter((path) => {
        return !path.split('/').some((segment) => {
          return SKIPPED_DIRECTORIES.has(segment);
        });
      })
      .map((path) => {
        return join(target, path);
      })
      .filter((path) => {
        return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
      });
  }

  /** What `git` printed, or `undefined` when it cannot be started or exits with an error. */
  private static git(opts: { cwd: string; args: string[] }): string | undefined {
    const run = spawnSync('git', opts.args, {
      cwd: opts.cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    return run.error || run.status !== 0 ? undefined : run.stdout;
  }

  private static fromWalk(opts: { target: string }): string[] {
    const files: string[] = [];

    const entries = readdirSync(opts.target, { withFileTypes: true });

    for (const entry of entries) {
      const path = join(opts.target, entry.name);

      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith('.')) {
          files.push(...CodemodFiles.fromWalk({ target: path }));
        }
      } else if (entry.isFile() && CodemodFiles.isSource({ name: entry.name })) {
        files.push(path);
      }
    }

    return files;
  }

  /**
   * The files under `target` a write could not be undone with git: changed, staged or untracked.
   * `undefined` outside a repository or without git, where there is nothing to check.
   */
  static dirty(opts: { target: string }): Set<string> | undefined {
    const { target } = opts;
    const cwd = statSync(target).isFile() ? dirname(target) : target;
    const queries = [
      ['ls-files', '--modified', '--others', '--exclude-standard', '-z'],
      ['diff', '--cached', '--name-only', '--relative', '-z'],
    ];
    const paths = new Set<string>();

    for (const query of queries) {
      const output = CodemodFiles.git({ cwd, args: query });

      if (output === undefined) {
        return undefined;
      }

      const outputPaths = output.split('\0');

      for (const path of outputPaths) {
        if (path !== '') {
          paths.add(join(cwd, path));
        }
      }
    }

    return paths;
  }
}
