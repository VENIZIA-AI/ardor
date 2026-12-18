import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { build, createServer } from 'vite';

import { foreignScope } from '#src/vite/foreign-scope.plugin';

import { makeScratch, removeScratch } from './fixture.ts';

const SCOPE = '@scope ([data-foreign-scope="inventory"])';

const SCOPE_MINIFIED_PATTERN = /@scope\s*\(\[data-foreign-scope="?inventory"?\]\)/;

const TIMEOUT = 60_000;

let root = '';

const buildSheets = async (opts: { minify: boolean }): Promise<string[]> => {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [foreignScope({ name: 'inventory' })],
    css: { postcss: { plugins: [] } },
    build: opts.minify ? { write: false } : { write: false, cssMinify: false, minify: false },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap((output) => {
    return 'output' in output ? output.output : [];
  });

  return chunks.flatMap((chunk) => {
    if (chunk.type !== 'asset' || !chunk.fileName.endsWith('.css')) {
      return [];
    }

    return [String(chunk.source)];
  });
};

beforeAll(() => {
  root = makeScratch({ prefix: 'foreign-scope-' });
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><html><body><script type="module" src="/src/main.js"></script></body></html>',
  );
  writeFileSync(join(root, 'src', 'main.js'), "import './style.css';\n");
  writeFileSync(join(root, 'src', 'style.css'), 'html { margin: 0; } .a { color: red; }\n');
});

afterAll(() => {
  removeScratch({ root });
});

describe('foreignScope in real Vite', () => {
  test(
    'the build emits a css asset wrapped in the scope',
    async () => {
      const sheets = await buildSheets({ minify: false });

      expect(sheets.length).toBe(1);
      expect(sheets[0]).toContain(SCOPE);
      expect(sheets[0]).toContain(':scope');
    },
    TIMEOUT,
  );

  test(
    'the build with the default css minifier keeps the scope block',
    async () => {
      const sheets = await buildSheets({ minify: true });

      expect(sheets.length).toBe(1);
      expect(sheets[0]).toMatch(SCOPE_MINIFIED_PATTERN);
    },
    TIMEOUT,
  );

  test(
    'the dev server serves the css module wrapped in the scope',
    async () => {
      const server = await createServer({
        root,
        configFile: false,
        logLevel: 'silent',
        appType: 'custom',
        server: { middlewareMode: true },
        plugins: [foreignScope({ name: 'inventory' })],
        css: { postcss: { plugins: [] } },
      });

      try {
        const module = await server.transformRequest('/src/style.css?direct');

        expect(module?.code).toContain(SCOPE);
      } finally {
        await server.close();
      }
    },
    TIMEOUT,
  );
});
