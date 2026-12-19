import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

// The example is a script: it runs its round trip and exits 1 on unexpected data, so it is run as one.
describe('the IPC data provider', () => {
  test('lists, reads and signs in over the in-memory transport', () => {
    const run = Bun.spawnSync(['bun', 'src/index.ts'], {
      cwd: resolve(import.meta.dir, '..', '..'),
      stdout: 'pipe',
      stderr: 'pipe',
    });

    expect(run.stderr.toString()).toBe('');
    expect(run.stdout.toString()).toContain('[ipc] OK');
    expect(run.exitCode).toBe(0);
  });

  test('the built file lists its configuration and runs the same round trip', () => {
    const cwd = resolve(import.meta.dir, '..', '..');
    const build = Bun.spawnSync(['sh', 'scripts/compile.sh'], {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const run = Bun.spawnSync(['bun', 'dist/index.js'], { cwd, stdout: 'pipe', stderr: 'pipe' });

    expect(build.exitCode).toBe(0);
    expect(run.stderr.toString()).toBe('');
    expect(run.stdout.toString()).toContain('[ipc] OK');
    expect(run.exitCode).toBe(0);
  });
});
