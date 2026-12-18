import type { Processor } from 'postcss';
import type { Plugin } from 'vite';

import { ForeignName } from '../foreign/wire/common/constants/index.ts';
import { foreignScopeCss } from './foreign-scope-css.ts';

/** The options of the `foreignScope` plugin. */
export interface IForeignScopeOptions {
  /**
   * The remote's name: the value of the `data-foreign-scope` attribute its container carries.
   * Starts with `a-z`, then only `a-z`, `0-9`, `_` and `-`.
   */
  name: string;
}

const STYLESHEET_PATTERN =
  /\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)|lang\.(css|less|sass|scss|styl|stylus|pcss|postcss|sss)$/;

const NOT_A_STYLESHEET_PATTERN = /[?&](url|raw|worker|sharedworker)(?:&|$)/;

/**
 * Scopes a remote's CSS at compile time, in dev and in the build: wraps every stylesheet in
 * `@scope ([data-foreign-scope="<name>"])`, rewrites `:root`, `html` and `body` to `:scope` and renames
 * every `@keyframes` to `<name>__<keyframes>` with its references. It runs after Vite's own CSS
 * pipeline (Sass, Tailwind, the project's `postcss.config`), so it works on the final CSS.
 * Needs the optional peer `postcss`, loaded on the first stylesheet.
 *
 * A keyframes and the uses of it must be in the same file: each stylesheet is scoped on its own, so
 * a use in another file keeps the old name and no longer finds the keyframes.
 *
 * @example
 * ```ts
 * import { foreignScope } from '@venizia/ardor/vite';
 * import { defineConfig } from 'vite';
 *
 * export default defineConfig({ plugins: [foreignScope({ name: 'inventory' })] });
 * ```
 */
export const foreignScope = (opts: IForeignScopeOptions): Plugin => {
  ForeignName.assert({ name: opts.name, scope: 'foreignScope' });

  let processor: Promise<Processor> | undefined;

  const loadProcessor = async (): Promise<Processor> => {
    const postcss = await import('postcss');

    return postcss.default([foreignScopeCss({ name: opts.name })]);
  };

  return {
    name: 'ardor:foreign-scope',

    async transform(code, id) {
      if (!STYLESHEET_PATTERN.test(id) || NOT_A_STYLESHEET_PATTERN.test(id)) {
        return undefined;
      }

      processor ??= loadProcessor();
      const current = await processor;
      const result = await current.process(code, { from: id, map: { inline: false } });

      return { code: result.css, map: result.map?.toString() ?? null };
    },
  };
};
