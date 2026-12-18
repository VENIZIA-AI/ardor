import { BuildInfoResolver } from '@venizia/ignis-boot/build-info';
import { getError } from '@venizia/ignis-inversion';
import type { Plugin } from 'vite';

/** The options of the `buildInfoFile` plugin. */
export interface IBuildInfoFileOptions {
  /**
   * The app folder, where its package.json is.
   * @default process.cwd()
   */
  root?: string;
  /**
   * The file's path under the output folder and under the dev server's base; relative, with no `..` segment.
   * @default 'build-info.json'
   */
  fileName?: string;
}

/**
 * Emits `build-info.json` into the build and serves it on the dev server: the stamp of IGNIS's
 * `BuildInfoResolver` (service, version, commit, branch, build time and the installed versions of
 * the `@venizia/*` dependencies). The shape is `IBuildInfoFile` of `@venizia/ardor`.
 *
 * @example
 * ```ts
 * import { buildInfoFile } from '@venizia/ardor/vite';
 * import { defineConfig } from 'vite';
 *
 * export default defineConfig({ plugins: [buildInfoFile()] });
 * ```
 */
export const buildInfoFile = (opts: IBuildInfoFileOptions = {}): Plugin => {
  const { root = process.cwd(), fileName = 'build-info.json' } = opts;

  if (fileName.startsWith('/') || fileName.split('/').includes('..')) {
    throw getError({
      message: `[buildInfoFile] fileName '${fileName}' is not valid | Use a relative path with no '..' segment`,
    });
  }

  // One stamp per run, so every request and every output carry the same builtAt.
  let body: Promise<string> | undefined;

  const load = () => {
    return (body ??= BuildInfoResolver.getInstance()
      .resolve({ root })
      .then(({ service, version, commit, branch, builtAt, frameworks }) => {
        const info = { service, version, commit, branch, builtAt, frameworks };

        return `${JSON.stringify(info, null, 2)}\n`;
      })
      .catch((error) => {
        body = undefined;

        throw error;
      }));
  };

  return {
    name: 'ardor:build-info-file',

    buildStart() {
      body = undefined;
    },

    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `${server.config.base}${fileName}`) {
          next();

          return;
        }

        load().then((text) => {
          response.setHeader('content-type', 'application/json; charset=utf-8');
          response.setHeader('cache-control', 'no-store');
          response.end(text);
        }, next);
      });
    },

    async generateBundle() {
      const text = await load();
      this.emitFile({ type: 'asset', fileName, source: text });
    },
  };
};
