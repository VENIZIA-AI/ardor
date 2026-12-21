import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

/** A contract file is imported by the Vite config of an app, so it may import only these. */
const ALLOWED = [
  '@venizia/ardor/host',
  '@venizia/ardor/remote',
  '@venizia/ignis-helpers/common',
  'zod',
];

const SPECIFIER = /^\s*(?:import|export)\s(?:[^;]*?from\s+)?['"]([^'"]+)['"]/gm;

const DYNAMIC_IMPORT = /\bimport\s*\(/;

const importsOf = async (opts: { path: string }): Promise<string[]> => {
  const source = await Bun.file(opts.path).text();

  return [...source.matchAll(SPECIFIER)].map((match) => {
    return match[1] ?? '';
  });
};

describe('the contract file of the example', () => {
  test('has no dynamic import', async () => {
    const source = await Bun.file(join(import.meta.dir, '..', 'contract.ts')).text();

    expect(DYNAMIC_IMPORT.test(source)).toBe(false);
  });

  test('imports only its schemas and constants: no app code, so a Vite config can import it', async () => {
    const specifiers = await importsOf({ path: join(import.meta.dir, '..', 'contract.ts') });

    expect(specifiers.length).toBeGreaterThan(0);
    expect(
      specifiers.filter((specifier) => {
        return !ALLOWED.includes(specifier);
      }),
    ).toEqual([]);
  });
});
