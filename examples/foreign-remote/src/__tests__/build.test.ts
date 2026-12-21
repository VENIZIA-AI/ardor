import { IPCContract } from '@venizia/ardor/remote';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { InventoryContract } from 'foreign-host/contract';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import postcss, { type Node } from 'postcss';

const BUILD_SCRIPT = join(import.meta.dir, 'build-remote.ts');

const SCOPE_PARAMS = /^\(\[data-foreign-scope="?inventory"?\]\)$/;

const TIMEOUT = 120_000;

// Scratch lives inside the repository (V-B-08), never in the system temp folder.
const SCRATCH_ROOT = join(import.meta.dir, '..', '..', '..', '..', '.agents', 'local', 'tmp');

interface IBuilt {
  outDir: string;
  entryName: string;
  exposeChunks: string[];
  sheets: string[];
}

const field = (opts: { value: unknown; path: string[] }): unknown => {
  return opts.path.reduce<unknown>((value, key) => {
    return Reflect.get(Object(value), key);
  }, opts.value);
};

/**
 * Builds in a process of its own: @module-federation/vite numbers its virtual modules per process, so a
 * second build in one process differs from the first. It also turns itself off under NODE_ENV=test,
 * which bun test sets, unless MFE_VITE_NO_TEST_ENV_CHECK is true.
 */
const buildRemote = async (opts: {
  root: string;
  name: string;
  variant: 'first' | 'changed';
}): Promise<IBuilt> => {
  const outDir = join(opts.root, opts.name);
  const child = Bun.spawn(['bun', BUILD_SCRIPT, outDir, opts.variant], {
    env: { ...process.env, MFE_VITE_NO_TEST_ENV_CHECK: 'true' },
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const exitCode = await child.exited;

  if (exitCode !== 0) {
    const stderr = new Response(child.stderr);
    const text = await stderr.text();

    throw new Error(`the remote build failed: ${text}`);
  }

  const manifest: unknown = JSON.parse(readFileSync(join(outDir, 'mf-manifest.json'), 'utf8'));
  const exposes = field({ value: manifest, path: ['exposes'] });
  const exposeChunks = (Array.isArray(exposes) ? exposes : []).flatMap((expose: unknown) => {
    const sync = field({ value: expose, path: ['assets', 'js', 'sync'] });

    return Array.isArray(sync) ? sync.map(String) : [];
  });
  const assets = join(outDir, 'assets');
  const sheets = readdirSync(assets)
    .filter((name) => {
      return name.endsWith('.css');
    })
    .map((name) => {
      return readFileSync(join(assets, name), 'utf8');
    });

  return {
    outDir,
    entryName: String(field({ value: manifest, path: ['metaData', 'remoteEntry', 'name'] })),
    exposeChunks,
    sheets,
  };
};

const ancestors = (opts: { node: Node }): string[] => {
  const names: string[] = [];
  let parent = opts.node.parent;

  while (parent && parent.type !== 'root') {
    if (parent.type === 'atrule' && 'name' in parent && 'params' in parent) {
      names.push(`@${String(parent.name)} ${String(parent.params)}`);
    }

    parent = parent.parent;
  }

  return names;
};

const isScoped = (opts: { node: Node }): boolean => {
  return ancestors(opts).some((name) => {
    return name.startsWith('@scope ') && SCOPE_PARAMS.test(name.slice('@scope '.length));
  });
};

const rulesOf = (opts: { sheets: string[] }) => {
  return opts.sheets.flatMap((sheet) => {
    const rules: Array<{ selector: string; isScoped: boolean; isKeyframe: boolean }> = [];

    postcss.parse(sheet).walkRules((rule) => {
      rules.push({
        selector: rule.selector,
        isScoped: isScoped({ node: rule }),
        isKeyframe: ancestors({ node: rule }).some((name) => {
          return name.startsWith('@keyframes');
        }),
      });
    });

    return rules;
  });
};

let root: string;

let first: IBuilt;

let unchanged: IBuilt;

let changed: IBuilt;

beforeAll(async () => {
  mkdirSync(SCRATCH_ROOT, { recursive: true });
  root = mkdtempSync(join(SCRATCH_ROOT, 'foreign-remote-build-'));

  const builds = await Promise.all([
    buildRemote({ root, name: 'first', variant: 'first' }),
    buildRemote({ root, name: 'unchanged', variant: 'first' }),
    buildRemote({ root, name: 'changed', variant: 'changed' }),
  ]);

  [first, unchanged, changed] = builds;
}, TIMEOUT);

afterAll(() => {
  if (root) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('the remote build', () => {
  test('writes mf-manifest.json naming a hashed remoteEntry that exists', () => {
    expect(first.entryName).toMatch(/^remoteEntry-[\w-]+\.js$/);
    expect(existsSync(join(first.outDir, first.entryName))).toBe(true);
  });

  test('keeps the entry name when the source is unchanged: the hash follows the content', () => {
    expect(unchanged.exposeChunks).toEqual(first.exposeChunks);
    expect(unchanged.entryName).toBe(first.entryName);
  });

  test('gives a new entry name when the source changes', () => {
    expect(changed.exposeChunks).not.toEqual(first.exposeChunks);
    expect(changed.entryName).not.toBe(first.entryName);
  });
});

describe('the remote contract file', () => {
  test('foreign-contract.json equals IPCContract.describe of the inventory contract, and names no callers', () => {
    const text = readFileSync(join(first.outDir, 'foreign-contract.json'), 'utf8');
    const written: unknown = JSON.parse(text);

    expect(text).not.toContain('callers');

    expect(written).toEqual(
      JSON.parse(JSON.stringify(IPCContract.describe({ contract: InventoryContract }))),
    );
  });
});

describe('the remote CSS', () => {
  test('the project postcss.config still runs, and its rule lands inside @scope', () => {
    const markers = rulesOf({ sheets: first.sheets }).filter((rule) => {
      return rule.selector === '.postcss-marker';
    });

    expect(markers.length).toBeGreaterThan(0);
    expect(
      markers.every((rule) => {
        return rule.isScoped;
      }),
    ).toBe(true);
  });

  test('the Tailwind utilities the remote uses land inside @scope', () => {
    const rules = rulesOf({ sheets: first.sheets });

    for (const utility of ['.rounded-lg', '.p-4', '.border-red-600', '.font-bold']) {
      const found = rules.filter((rule) => {
        return rule.selector === utility;
      });

      expect(found.length, utility).toBeGreaterThan(0);
      expect(
        found.every((rule) => {
          return rule.isScoped;
        }),
        utility,
      ).toBe(true);
    }
  });

  test('the :root rule of the source becomes :scope and the 40px font size stays', () => {
    const roots = rulesOf({ sheets: first.sheets }).filter((rule) => {
      return rule.selector.split(',').some((selector) => {
        return selector.trim() === ':scope';
      });
    });
    const css = first.sheets.join('\n');

    expect(roots.length).toBeGreaterThan(0);
    expect(css).toMatch(/:scope\s*\{[^}]*font-size:\s*40px/);
    expect(css).not.toMatch(/:root\s*\{[^}]*font-size:\s*40px/);
  });

  test('no rule of the remote sits outside @scope, keyframes aside', () => {
    const outside = rulesOf({ sheets: first.sheets }).filter((rule) => {
      return !rule.isScoped && !rule.isKeyframe;
    });

    expect(outside).toEqual([]);
  });
});
