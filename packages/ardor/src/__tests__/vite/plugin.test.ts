import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { IBuildInfoFile } from '@venizia/ardor-kernel';
import { BuildInfoEnvironmentKeys, BuildInfoResolver } from '@venizia/ignis-boot/build-info';
import { build, createServer, type ViteDevServer } from 'vite';

import { buildInfoFile } from '#src/vite/build-info.plugin';

import { makeScratch, removeScratch, writeFiles } from './fixture.ts';

const appFiles = {
  'package.json': JSON.stringify({
    name: '@acme/shop',
    version: '1.2.3',
    private: true,
    type: 'module',
    dependencies: { '@venizia/ardor': 'catalog:' },
  }),
  'node_modules/@venizia/ardor/package.json': JSON.stringify({
    name: '@venizia/ardor',
    version: '0.4.3',
  }),
  'src/main.ts': "console.log('app');\n",
};

const ENVIRONMENT = {
  APP_BUILD_COMMIT: '0123456789abcdef0123',
  APP_BUILD_BRANCH: 'release/1.2',
};

// CI sets some of these itself (GITHUB_REF_NAME is the version on a branch build): the test owns all of them.
const KEYS = [
  ...BuildInfoEnvironmentKeys.VERSION,
  ...BuildInfoEnvironmentKeys.COMMIT,
  ...BuildInfoEnvironmentKeys.BRANCH,
  ...BuildInfoEnvironmentKeys.BUILT_AT,
];

const saved: Record<string, string | undefined> = {};

const setPipelineEnvironment = () => {
  for (const key of KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }

  Object.assign(process.env, ENVIRONMENT);
};

const restoreEnvironment = () => {
  const savedEntries = Object.entries(saved);

  for (const [key, value] of savedEntries) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
};

describe('buildInfoFile', () => {
  let root: string;

  beforeAll(() => {
    root = makeScratch({ prefix: 'build-info-' });
    writeFiles({ root, files: appFiles });
    setPipelineEnvironment();
  });

  afterAll(() => {
    restoreEnvironment();
    removeScratch({ root });
  });

  const buildApp = async (opts: { fileName?: string; outDir: string }) => {
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [buildInfoFile({ root, fileName: opts.fileName })],
      build: { outDir: opts.outDir, rolldownOptions: { input: 'src/main.ts' } },
    });
  };

  const readEmitted = (opts: { path: string }): IBuildInfoFile => {
    return JSON.parse(readFileSync(join(root, opts.path), 'utf8'));
  };

  test('refuses a file name with a .. segment or a leading slash when it is created', () => {
    expect(() => {
      return buildInfoFile({ fileName: '../build-info.json' });
    }).toThrow('fileName');
    expect(() => {
      return buildInfoFile({ fileName: 'a/../b.json' });
    }).toThrow('fileName');
    expect(() => {
      return buildInfoFile({ fileName: '/build-info.json' });
    }).toThrow('fileName');
  });

  test('a build writes the stamp of the pipeline, the app and its installed framework versions', async () => {
    await buildApp({ outDir: 'dist' });

    const info = readEmitted({ path: 'dist/build-info.json' });

    expect(info.service).toBe('@acme/shop');
    expect(info.version).toBe('1.2.3');
    expect(info.commit).toBe('0123456789ab');
    expect(info.branch).toBe('release/1.2');
    expect(info.frameworks).toEqual({ '@venizia/ardor': '0.4.3' });
    expect(Object.keys(info)).toEqual([
      'service',
      'version',
      'commit',
      'branch',
      'builtAt',
      'frameworks',
    ]);
  });

  test('a file name with a folder is written under the output folder and nowhere else', async () => {
    await buildApp({ outDir: 'dist-meta', fileName: 'meta/info.json' });

    expect(existsSync(join(root, 'dist-meta', 'meta', 'info.json'))).toBe(true);
    expect(existsSync(join(root, 'meta'))).toBe(false);
    expect(existsSync(resolve(root, '..', 'info.json'))).toBe(false);
  });

  test('a second build of the same plugin stamps its own time', async () => {
    const plugin = buildInfoFile({ root });

    const buildOnce = (opts: { outDir: string }) => {
      return build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [plugin],
        build: { outDir: opts.outDir, rolldownOptions: { input: 'src/main.ts' } },
      });
    };

    await buildOnce({ outDir: 'dist-a' });
    await Bun.sleep(5);
    await buildOnce({ outDir: 'dist-b' });

    const first = readEmitted({ path: 'dist-a/build-info.json' });
    const second = readEmitted({ path: 'dist-b/build-info.json' });

    expect(second.builtAt).not.toBe(first.builtAt);
  });

  describe('the dev server', () => {
    let server: ViteDevServer;
    let origin: string;

    const startServer = async (opts: { base?: string }) => {
      const started = await createServer({
        root,
        base: opts.base,
        configFile: false,
        logLevel: 'silent',
        appType: 'custom',
        server: { port: 0, hmr: false, watch: null },
        plugins: [buildInfoFile({ root })],
      });

      await started.listen();

      return started;
    };

    beforeAll(async () => {
      const result = await startServer({});
      server = result;
      origin = server.resolvedUrls?.local[0] ?? '';
    });

    afterAll(async () => {
      await server.close();
    });

    test('serves the stamp as JSON that is never cached', async () => {
      const response = await fetch(`${origin}build-info.json`);
      const info: IBuildInfoFile = await response.json();

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(info.commit).toBe('0123456789ab');
      expect(info.frameworks).toEqual({ '@venizia/ardor': '0.4.3' });
    });

    test('a query string does not change the answer, and every request carries the same text', async () => {
      const result2 = await fetch(`${origin}build-info.json`);
      const first = await result2.text();
      const result3 = await fetch(`${origin}build-info.json?t=1`);
      const second = await result3.text();

      expect(second).toBe(first);
    });

    test('another path is left to the rest of the dev server', async () => {
      const response = await fetch(`${origin}other.json`);

      expect(response.status).toBe(404);
    });

    test('a resolver that fails answers the request with an error, and the next request tries again', async () => {
      const resolver = spyOn(BuildInfoResolver.getInstance(), 'resolve').mockRejectedValueOnce(
        new Error('resolver failed'),
      );
      const retrying = await startServer({});

      try {
        const url = `${retrying.resolvedUrls?.local[0] ?? ''}build-info.json`;
        const first = await fetch(url);
        const second = await fetch(url);

        expect(first.status).toBe(500);
        expect(second.status).toBe(200);
        expect(resolver).toHaveBeenCalledTimes(2);
      } finally {
        resolver.mockRestore();
        await retrying.close();
      }
    });

    test('the file lives under the base of the dev server', async () => {
      const underBase = await startServer({ base: '/app/' });

      try {
        const response = await fetch(`${underBase.resolvedUrls?.local[0] ?? ''}build-info.json`);

        expect(response.status).toBe(200);
      } finally {
        await underBase.close();
      }
    });
  });
});
