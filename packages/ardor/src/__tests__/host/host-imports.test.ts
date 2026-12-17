import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

const SOURCE = join(import.meta.dir, '../..');
const FORBIDDEN = [
  '@venizia/ardor',
  '@venizia/ardor-admin',
  '@venizia/ardor-kernel',
  '@venizia/ardor-react',
  'react',
  'react-dom',
  'react-admin',
  'ra-core',
  'ra-i18n-polyglot',
];
const OUTSIDE = [
  '..',
  '../..',
  '../index',
  '../ardor',
  '../codemod',
  '../repository',
  '../testing',
  '../vite',
];
const SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

const filesOf = (opts: { folder: string }): string[] => {
  const entries = readdirSync(join(SOURCE, opts.folder), { withFileTypes: true });

  return entries.flatMap((entry) => {
    const path = join(opts.folder, entry.name);

    if (entry.isDirectory()) {
      return filesOf({ folder: path });
    }

    return entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') ? [path] : [];
  });
};

const specifiersOf = (opts: { folder: string }): string[] => {
  const files = filesOf({ folder: opts.folder });

  return files.flatMap((file) => {
    const text = readFileSync(join(SOURCE, file), 'utf8');
    const matches = text.matchAll(SPECIFIER);

    return [...matches].map((match) => {
      return match[1] ?? '';
    });
  });
};

const isForbidden = (specifier: string): boolean => {
  const isPackage = FORBIDDEN.some((name) => {
    return specifier === name || specifier.startsWith(`${name}/`);
  });

  return isPackage || specifier.startsWith('@/') || OUTSIDE.includes(specifier);
};

describe('the host, remote and wire entries carry none of ARDOR core', () => {
  test.each(['host', 'remote', 'wire'])(
    '%s imports no ARDOR core, react or react-admin',
    (folder) => {
      const specifiers = specifiersOf({ folder });
      const found = specifiers.filter(isForbidden);

      expect(found).toEqual([]);
    },
  );

  test('the check finds an import of each form it claims to', () => {
    const sample = [
      "import x from 'react';",
      'import y from "ra-core";',
      "import '@venizia/ardor-admin';",
      "const z = await import('../ardor');",
      "export { q } from '@/ardor';",
    ].join('\n');
    const found = [...sample.matchAll(SPECIFIER)].map((match) => {
      return match[1] ?? '';
    });

    expect(found.filter(isForbidden)).toEqual(found);
    expect(found.length).toBe(5);
  });
});
