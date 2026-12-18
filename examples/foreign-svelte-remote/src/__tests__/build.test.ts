import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import postcss, { type Node } from 'postcss';

const ROOT = join(import.meta.dir, '..', '..');

const TIMEOUT = 120_000;

const SCOPE = /^\(\[data-foreign-scope="?tally"?\]\)$/;

// Scratch lives inside the repository (V-B-08), never in the system temp folder.
const SCRATCH_ROOT = join(ROOT, '..', '..', '.agents', 'local', 'tmp');

let outDir: string;

let sheets: string[];

let manifest: unknown;

const isScoped = (opts: { node: Node }): boolean => {
  let parent = opts.node.parent;

  while (parent && parent.type !== 'root') {
    if (parent.type === 'atrule' && 'name' in parent && 'params' in parent) {
      const isScope = parent.name === 'scope' && SCOPE.test(String(parent.params));

      if (isScope) {
        return true;
      }
    }

    parent = parent.parent;
  }

  return false;
};

beforeAll(() => {
  mkdirSync(SCRATCH_ROOT, { recursive: true });
  outDir = mkdtempSync(join(SCRATCH_ROOT, 'foreign-svelte-remote-build-'));

  // @module-federation/vite returns no plugins under NODE_ENV=test, which bun test sets.
  const env = { ...process.env };

  delete env.NODE_ENV;

  const built = Bun.spawnSync(
    [
      join(ROOT, 'node_modules', '.bin', 'vite'),
      'build',
      '--config',
      '.configs/builders/vite.config.ts',
      '--outDir',
      outDir,
      '--emptyOutDir',
    ],
    { cwd: ROOT, env, stdout: 'ignore', stderr: 'pipe' },
  );

  if (built.exitCode !== 0) {
    throw new Error(`[test] the remote build failed: ${built.stderr.toString()}`);
  }

  manifest = JSON.parse(readFileSync(join(outDir, 'mf-manifest.json'), 'utf8'));
  sheets = readdirSync(join(outDir, 'assets'))
    .filter((name) => {
      return name.endsWith('.css');
    })
    .map((name) => {
      return readFileSync(join(outDir, 'assets', name), 'utf8');
    });
}, TIMEOUT);

afterAll(() => {
  if (outDir) {
    rmSync(outDir, { recursive: true, force: true });
  }
});

describe('the Svelte remote build', () => {
  test('names the remote and exposes ./application', () => {
    const name = Reflect.get(Object(manifest), 'name');
    const exposes = Reflect.get(Object(manifest), 'exposes');

    expect(name).toBe('tally');
    expect(
      Array.isArray(exposes)
        ? exposes.map((expose) => {
            return Reflect.get(expose, 'path');
          })
        : [],
    ).toEqual(['./application']);
  });

  test('every rule of the component CSS lands inside @scope', () => {
    const rules: Array<{ selector: string; isScoped: boolean }> = [];

    for (const sheet of sheets) {
      postcss.parse(sheet).walkRules((rule) => {
        rules.push({ selector: rule.selector, isScoped: isScoped({ node: rule }) });
      });
    }

    expect(rules.length).toBeGreaterThan(0);
    expect(
      rules.every((rule) => {
        return rule.isScoped;
      }),
    ).toBe(true);
    expect(
      rules.map((rule) => {
        return rule.selector;
      }),
    ).toContain(':scope');
    // Svelte adds its own class to a selector: `.card` becomes `.card.svelte-<hash>`.
    expect(
      rules.some((rule) => {
        return rule.selector.startsWith('.card');
      }),
    ).toBe(true);
  });
});
