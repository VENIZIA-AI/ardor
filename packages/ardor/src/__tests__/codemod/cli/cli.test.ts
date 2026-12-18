import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  linkSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { NamespaceCommand } from '#src/codemod/cli/commands';
import { Migration } from '#src/codemod/namespace/migration';
import { makeScratch, removeScratch, writeFiles } from '../../vite/fixture.ts';

const OLD =
  "import { getRuntimeConfig } from '@venizia/ardor';\nexport const a = getRuntimeConfig(1);\n";

const NEW =
  "import { RuntimeConfig } from '@venizia/ardor';\nexport const a = RuntimeConfig.get(1);\n";

const git = (opts: { cwd: string; args: string[] }) => {
  return Bun.spawnSync({
    cmd: ['git', '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...opts.args],
    cwd: opts.cwd,
    stdout: 'ignore',
    stderr: 'ignore',
  });
};

describe('ardor codemod namespace', () => {
  let root = '';
  let output: string[] = [];
  let errors: string[] = [];
  const spies: Array<{ mockRestore: () => void }> = [];

  const run = (args: string[]) => {
    return NamespaceCommand.run({ root, args });
  };

  // A clean tree: --write refuses a file with local changes, so a fixture is committed first.
  const seed = (files: Record<string, string>) => {
    writeFiles({ root, files });
    git({ cwd: root, args: ['add', '-A'] });
    git({ cwd: root, args: ['commit', '-q', '-m', 'seed'] });
  };

  beforeEach(() => {
    root = makeScratch({ prefix: 'ardor-codemod-' });
    output = [];
    errors = [];
    spies.push(
      spyOn(console, 'log').mockImplementation((line: unknown) => {
        output.push(String(line));
      }),
      spyOn(console, 'error').mockImplementation((line: unknown) => {
        errors.push(String(line));
      }),
    );
    git({ cwd: root, args: ['init', '-q'] });
    seed({ 'src/a.ts': OLD, 'src/untouched.ts': 'export const b = 1;\n' });
  });

  afterEach(() => {
    const spiesToRestore = spies.splice(0);

    for (const spy of spiesToRestore) {
      spy.mockRestore();
    }

    removeScratch({ root });
  });

  test('without a flag it lists the change and writes nothing', async () => {
    const code = await run([]);

    expect(code).toBe(0);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
    expect(output.join('\n')).toContain('would change');
    expect(output.join('\n')).toContain('a.ts');
    expect(output.join('\n')).toContain('Run again with --write');
  });

  test('--write rewrites the file, and a second run finds nothing to do', async () => {
    const result = await run(['--write']);
    expect(result).toBe(0);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(NEW);
    expect(readFileSync(join(root, 'src/untouched.ts'), 'utf8')).toBe('export const b = 1;\n');

    output.length = 0;

    const result2 = await run(['--check']);
    expect(result2).toBe(0);
    expect(output.join('\n')).toContain('0 files would change');
  });

  test('--check exits 1 while something would change, and writes nothing', async () => {
    const result = await run(['--check']);
    expect(result).toBe(1);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
  });

  test('--check exits 1 for what the codemod leaves, and lists it with its line', async () => {
    seed({
      'src/b.ts':
        "import { getRuntimeConfig } from '@venizia/ardor';\nexport const f = (getRuntimeConfig: boolean) => getRuntimeConfig;\n",
    });
    await run(['--write']);

    const result = await run(['--check']);
    expect(result).toBe(1);
    expect(errors.join('\n')).toContain('b.ts:1 getRuntimeConfig');
  });

  test('--check exits 1 for the removed hooks useSizer and useInjectableContainer', async () => {
    seed({
      'src/removed.ts':
        "import { useInjectableContainer, useSizer } from '@venizia/ardor';\nexport const a = [useInjectableContainer, useSizer];\n",
    });
    await run(['--write']);

    const result = await run(['--check']);
    expect(result).toBe(1);
    expect(errors.join('\n')).toContain('removed.ts:1 useInjectableContainer');
    expect(errors.join('\n')).toContain('removed.ts:1 useSizer');
  });

  test('--check exits 1 for IListFilter offset, and --write renames ISendResponse', async () => {
    seed({
      'src/alias.ts':
        "import type { IListFilter, ISendResponse } from '@venizia/ardor';\nexport const a = (f: IListFilter, r: ISendResponse) => [f.offset, r];\n",
    });
    await run(['--write']);

    expect(readFileSync(join(root, 'src/alias.ts'), 'utf8')).toContain('r: INetworkResponse');

    const result = await run(['--check']);
    expect(result).toBe(1);
    expect(errors.join('\n')).toContain('alias.ts:2 .offset');
  });

  test('--hooks moves a hook from the umbrella; without it the hook stays', async () => {
    seed({
      'src/hook.ts':
        "import { useRepository } from '@venizia/ardor';\nexport const a = useRepository;\n",
    });
    await run(['--write']);

    expect(readFileSync(join(root, 'src/hook.ts'), 'utf8')).toContain('{ useRepository }');

    git({ cwd: root, args: ['commit', '-q', '-am', 'codemod'] });
    await run(['--write', '--hooks']);

    expect(readFileSync(join(root, 'src/hook.ts'), 'utf8')).toBe(
      "import { Ardor } from '@venizia/ardor';\nexport const a = Ardor.useRepository;\n",
    );
  });

  test('--write refuses a file with local changes in a git repository', async () => {
    // Clean tree: written.
    const result = await run(['--write']);
    expect(result).toBe(0);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(NEW);

    // Dirty file: refused, and still the way it was.
    const edited = `${OLD}// a local edit\n`;

    writeFileSync(join(root, 'src/a.ts'), edited);

    const result2 = await run(['--write']);
    expect(result2).toBe(1);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(edited);
    expect(errors.join('\n')).toContain('refused src/a.ts');
  });

  // The downstream case: another codemod already changed a file, so the tree is dirty when this one runs.
  describe('a file another codemod already changed', () => {
    const OTHER = `${OLD}// changed by another codemod\n`;
    const OTHER_NEW = `${NEW}// changed by another codemod\n`;

    beforeEach(() => {
      seed({ 'src/b.ts': OLD });
      writeFileSync(join(root, 'src/a.ts'), OTHER);
    });

    test('a refusal is listed by name with the way to proceed, counted in the summary, and exits 1', async () => {
      const dry = await run([]);
      expect(dry).toBe(0);
      expect(output.join('\n')).toContain('2 files would change, 0 left for you');

      output = [];
      errors = [];

      const result = await run(['--write']);
      expect(result).toBe(1);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OTHER);
      expect(readFileSync(join(root, 'src/b.ts'), 'utf8')).toBe(NEW);
      expect(errors.join('\n')).toContain('refused src/a.ts');
      expect(errors.join('\n')).toContain('--allow-dirty');
      // one fewer than the dry run, and the line says why
      expect(output.join('\n')).toContain(
        '1 file changed, 1 refused (listed above), 0 left for you',
      );
    });

    test('--allow-dirty writes the file, keeps the other codemod edits, and matches the dry run', async () => {
      const result = await run(['--write', '--allow-dirty']);
      expect(result).toBe(0);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OTHER_NEW);
      expect(readFileSync(join(root, 'src/b.ts'), 'utf8')).toBe(NEW);
      expect(errors).toEqual([]);
      expect(output.join('\n')).toContain('2 files changed, 0 left for you');
    });

    test('--allow-dirty without --write is a usage error and writes nothing', async () => {
      const result = await run(['--allow-dirty']);
      expect(result).toBe(2);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OTHER);
      expect(errors.join('\n')).toContain('--allow-dirty only goes with --write');
    });
  });

  test('inside git it reads only the files git knows, so an ignored folder is never touched', async () => {
    seed({ '.gitignore': 'ignored/\n' });
    writeFiles({ root, files: { 'ignored/c.ts': OLD } });

    await run(['--write']);

    expect(readFileSync(join(root, 'ignored/c.ts'), 'utf8')).toBe(OLD);
  });

  describe('a symlink', () => {
    let elsewhere = '';

    beforeEach(() => {
      elsewhere = makeScratch({ prefix: 'ardor-codemod-target-' });
      writeFiles({ root: elsewhere, files: { 'other.ts': OLD } });
      symlinkSync(join(elsewhere, 'other.ts'), join(root, 'src/linked.ts'));
      git({ cwd: root, args: ['add', '-A'] });
      git({ cwd: root, args: ['commit', '-q', '-m', 'link'] });
    });

    afterEach(() => {
      removeScratch({ root: elsewhere });
    });

    test('is never written through, and is not listed', async () => {
      const code = await run(['--write']);

      expect(code).toBe(0);
      expect(readFileSync(join(elsewhere, 'other.ts'), 'utf8')).toBe(OLD);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(NEW);
      expect(output.join('\n')).not.toContain('linked.ts');
    });

    test('given as the target, is skipped too', async () => {
      const code = await run(['src/linked.ts', '--write']);

      expect(code).toBe(0);
      expect(readFileSync(join(elsewhere, 'other.ts'), 'utf8')).toBe(OLD);
    });
  });

  test('outside git it walks the folder and skips node_modules, dist and dot-directories', async () => {
    const outside = makeScratch({ prefix: 'ardor-codemod-nogit-' });
    const ceiling = process.env.GIT_CEILING_DIRECTORIES;

    // The scratch folder lives inside this repository; the ceiling hides the repository from git.
    process.env.GIT_CEILING_DIRECTORIES = join(outside, '..');

    try {
      writeFiles({
        root: outside,
        files: {
          'src/a.ts': OLD,
          'node_modules/x/b.ts': OLD,
          'dist/c.ts': OLD,
          '.hidden/d.ts': OLD,
        },
      });

      const result = await NamespaceCommand.run({
        root: outside,
        args: ['--write', '--allow-dirty'],
      });
      expect(result).toBe(0);
      expect(readFileSync(join(outside, 'src/a.ts'), 'utf8')).toBe(NEW);
      expect(readFileSync(join(outside, 'node_modules/x/b.ts'), 'utf8')).toBe(OLD);
      expect(readFileSync(join(outside, 'dist/c.ts'), 'utf8')).toBe(OLD);
      expect(readFileSync(join(outside, '.hidden/d.ts'), 'utf8')).toBe(OLD);
    } finally {
      if (ceiling === undefined) {
        delete process.env.GIT_CEILING_DIRECTORIES;
      } else {
        process.env.GIT_CEILING_DIRECTORIES = ceiling;
      }

      removeScratch({ root: outside });
    }
  });

  describe('--write is all or nothing and safe on odd input', () => {
    test('a file that fails stops every write, is named, and exits 1', async () => {
      seed({ 'src/b.ts': OLD, 'src/z-bad.ts': OLD });
      const original = Migration.run.bind(Migration);
      const spy = spyOn(Migration, 'run').mockImplementation((opts) => {
        if (opts.fileName.endsWith('z-bad.ts')) {
          throw new RangeError('Maximum call stack size exceeded');
        }

        return original(opts);
      });
      spies.push(spy);

      const code = await run(['--write']);

      expect(code).toBe(1);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
      expect(readFileSync(join(root, 'src/b.ts'), 'utf8')).toBe(OLD);
      expect(errors.join('\n')).toContain('failed src/z-bad.ts: Maximum call stack size exceeded');
      expect(output.join('\n')).toContain('1 failed (listed above), nothing was written');
    });

    test('a file that is not valid UTF-8 and would change is left alone and fails', async () => {
      const bytes = Buffer.concat([Buffer.from(OLD), Buffer.from([0x2f, 0x2f, 0xe9, 0x0a])]);
      writeFileSync(join(root, 'src/latin1.ts'), bytes);
      git({ cwd: root, args: ['add', '-A'] });
      git({ cwd: root, args: ['commit', '-q', '-m', 'latin1'] });

      const code = await run(['--write']);

      expect(code).toBe(1);
      expect(readFileSync(join(root, 'src/latin1.ts')).equals(bytes)).toBe(true);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
      expect(errors.join('\n')).toContain('failed src/latin1.ts: it is not valid UTF-8');
    });

    test('a file that is not valid UTF-8 and needs no change does not stop the others', async () => {
      writeFileSync(join(root, 'src/latin1.ts'), Buffer.from([0x2f, 0x2f, 0xe9, 0x0a]));
      git({ cwd: root, args: ['add', '-A'] });
      git({ cwd: root, args: ['commit', '-q', '-m', 'latin1'] });

      const code = await run(['--write']);

      expect(code).toBe(0);
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(NEW);
    });

    test('outside git --write refuses and writes nothing, unless --allow-dirty is given', async () => {
      const outside = makeScratch({ prefix: 'ardor-codemod-nogit2-' });
      const ceiling = process.env.GIT_CEILING_DIRECTORIES;
      process.env.GIT_CEILING_DIRECTORIES = join(outside, '..');

      try {
        writeFiles({ root: outside, files: { 'src/a.ts': OLD } });

        const refused = await NamespaceCommand.run({ root: outside, args: ['--write'] });
        expect(refused).toBe(1);
        expect(readFileSync(join(outside, 'src/a.ts'), 'utf8')).toBe(OLD);
        expect(errors.join('\n')).toContain('not a git repository');

        const dry = await NamespaceCommand.run({ root: outside, args: [] });
        expect(dry).toBe(0);

        const written = await NamespaceCommand.run({
          root: outside,
          args: ['--write', '--allow-dirty'],
        });
        expect(written).toBe(0);
        expect(readFileSync(join(outside, 'src/a.ts'), 'utf8')).toBe(NEW);
      } finally {
        if (ceiling === undefined) {
          delete process.env.GIT_CEILING_DIRECTORIES;
        } else {
          process.env.GIT_CEILING_DIRECTORIES = ceiling;
        }

        removeScratch({ root: outside });
      }
    });

    test('a failure while writing leaves every file as it was and no temporary file behind', async () => {
      if (process.getuid?.() === 0) {
        return;
      }

      seed({ 'sub/b.ts': OLD });
      chmodSync(join(root, 'sub'), 0o555);

      try {
        const code = await run(['--write']);

        expect(code).toBe(1);
        expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
        expect(readFileSync(join(root, 'sub/b.ts'), 'utf8')).toBe(OLD);
        expect(errors.join('\n')).toContain('failed sub/b.ts');
        expect(
          readdirSync(join(root, 'src')).filter((name) => {
            return name.endsWith('.codemod');
          }),
        ).toEqual([]);
      } finally {
        chmodSync(join(root, 'sub'), 0o755);
      }
    });

    test('a file swapped for a symlink while the codemod runs is not written through', async () => {
      const elsewhere = makeScratch({ prefix: 'ardor-codemod-swap-' });
      const outside = join(elsewhere, 'outside.ts');
      writeFileSync(outside, OLD);
      const original = Migration.run.bind(Migration);
      const spy = spyOn(Migration, 'run').mockImplementation((opts) => {
        const result = original(opts);

        if (opts.fileName.endsWith('src/a.ts')) {
          rmSync(opts.fileName);
          symlinkSync(outside, opts.fileName);
        }

        return result;
      });
      spies.push(spy);

      try {
        const code = await run(['--write']);

        expect(code).toBe(1);
        expect(readFileSync(outside, 'utf8')).toBe(OLD);
        expect(errors.join('\n')).toContain('failed src/a.ts: it changed while the codemod ran');
      } finally {
        removeScratch({ root: elsewhere });
      }
    });

    test('a hard link to a file outside the project is not written through, and the mode is kept', async () => {
      const elsewhere = makeScratch({ prefix: 'ardor-codemod-hard-' });
      const outside = join(elsewhere, 'outside.ts');
      writeFileSync(outside, OLD);
      rmSync(join(root, 'src/a.ts'));
      linkSync(outside, join(root, 'src/a.ts'));
      chmodSync(join(root, 'src/a.ts'), 0o755);

      try {
        const code = await run(['--write', '--allow-dirty']);

        expect(code).toBe(0);
        expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(NEW);
        expect(readFileSync(outside, 'utf8')).toBe(OLD);
        expect(statSync(join(root, 'src/a.ts')).mode & 0o777).toBe(0o755);
      } finally {
        removeScratch({ root: elsewhere });
      }
    });

    test('the reason of a failure is cleaned too, and --check exits 1 for it', async () => {
      const original = Migration.run.bind(Migration);
      const spy = spyOn(Migration, 'run').mockImplementation((opts) => {
        if (opts.fileName.endsWith('src/a.ts')) {
          throw new Error(`bad ${String.fromCharCode(27)}]0;title${String.fromCharCode(7)} \u202e`);
        }

        return original(opts);
      });
      spies.push(spy);

      const code = await run(['--check']);

      expect(code).toBe(1);
      const text = errors.join('\n');
      expect(text).toContain('failed src/a.ts: bad ?]0;title? ?');
      expect(text).not.toContain(String.fromCharCode(27));
      expect(text).not.toContain('\u202e');
    });

    test('a path that does not exist is a usage error, and a file that is not a source file is left alone', async () => {
      writeFiles({ root, files: { 'notes.md': OLD } });

      const result3 = await run(['nope']);
      expect(result3).toBe(2);
      expect(errors.join('\n')).toContain('no such file or folder');
      const result4 = await run(['notes.md', '--write', '--allow-dirty']);
      expect(result4).toBe(0);
      expect(readFileSync(join(root, 'notes.md'), 'utf8')).toBe(OLD);
      expect(existsSync(join(root, 'notes.md'))).toBe(true);
    });

    test('a control character in a file name is not sent to the terminal', async () => {
      const name = `src/evil${String.fromCharCode(27)}[2Jx.ts`;
      seed({ [name]: OLD });

      await run([]);

      expect([...output, ...errors].join('\n')).not.toContain(String.fromCharCode(27));
      expect(output.join('\n')).toContain('src/evil?[2Jx.ts');
    });
  });

  test('a usage error exits 2 and touches nothing', async () => {
    const result = await run(['--nope']);
    expect(result).toBe(2);
    const result2 = await run(['--write', '--check']);
    expect(result2).toBe(2);
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(OLD);
    expect(errors.join('\n')).toContain('Usage: ardor codemod namespace');
  });

  test('--help prints the usage', async () => {
    const result = await run(['--help']);
    expect(result).toBe(0);
    expect(output.join('\n')).toContain('RuntimeConfig.get');
  });
});
