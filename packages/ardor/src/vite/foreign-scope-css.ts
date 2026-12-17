import { getError } from '@venizia/ignis-inversion';
import type { AtRule, ChildNode, Helpers, PluginCreator, Root } from 'postcss';

import { ForeignAttributes } from '../wire/foreign-attributes';

/** The options of the PostCSS step `foreignScopeCss`. */
export interface IForeignScopeCssOptions {
  /**
   * The remote's name: the value of the `data-foreign-scope` attribute its container carries.
   * Starts with `a-z`, then only `a-z`, `0-9` and `-`.
   */
  name: string;
}

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const KEYFRAMES_PATTERN = /keyframes$/;
const ANIMATION_PROPERTY_PATTERN = /^(-\w+-)?animation(-name)?$/;
const VALUE_TOKEN_PATTERN = /url\([^)]*\)|"[^"]*"|'[^']*'|[\w./-]+/g;
const QUOTES_PATTERN = /^["']|["']$/g;
const WHITESPACE_PATTERN = /\s+/g;
const ELEMENT_PATTERN = /(^|[\s,>+~(])(html|body)(?![\w-])/g;
const ROOT_PATTERN = /:root|:host(?![\w-(])/g;
const SCOPE_RUN_PATTERN = /:scope(?:\s+:scope)+(?![\w-])/g;
const KEYFRAMES_SEPARATOR = '__';
const ONCE_HOOK = 'Once';
const OUTSIDE_AT_RULES = new Set([
  'charset',
  'import',
  'namespace',
  'page',
  'font-face',
  'property',
]);
const POSTCSS_MARK = true as const;

const isOutside = (node: ChildNode): boolean => {
  if (node.type !== 'atrule') {
    return false;
  }

  if (OUTSIDE_AT_RULES.has(node.name) || KEYFRAMES_PATTERN.test(node.name)) {
    return true;
  }

  return node.name === 'layer' && node.nodes === undefined;
};

const toScopeSelector = (selector: string): string => {
  return selector
    .replace(ELEMENT_PATTERN, '$1:scope')
    .replace(ROOT_PATTERN, ':scope')
    .replace(SCOPE_RUN_PATTERN, ':scope');
};

const compact = (text: string): string => {
  return text.replace(WHITESPACE_PATTERN, '');
};

const renameKeyframes = (root: Root, prefix: string): Map<string, string> => {
  const renamed = new Map<string, string>();

  root.walkAtRules(KEYFRAMES_PATTERN, (rule: AtRule) => {
    const original = rule.params.trim().replace(QUOTES_PATTERN, '');
    const next = original.startsWith(prefix) ? original : `${prefix}${original}`;
    renamed.set(original, next);
    rule.params = next;
  });

  return renamed;
};

const renameValue = (value: string, renamed: Map<string, string>, isAnimation: boolean): string => {
  return value.replace(VALUE_TOKEN_PATTERN, (token) => {
    const isString = token.startsWith('"') || token.startsWith("'");

    if (!isString) {
      return renamed.get(token) ?? token;
    }

    if (!isAnimation) {
      return token;
    }

    return renamed.get(token.slice(1, -1)) ?? token;
  });
};

const renameReferences = (root: Root, renamed: Map<string, string>): void => {
  root.walkDecls((decl) => {
    const isAnimation = ANIMATION_PROPERTY_PATTERN.test(decl.prop);

    if (!isAnimation && !decl.prop.startsWith('--')) {
      return;
    }

    decl.value = renameValue(decl.value, renamed, isAnimation);
  });
};

const wrap = (root: Root, scope: AtRule): void => {
  const outside: ChildNode[] = [];
  const nodes = [...root.nodes];

  for (const node of nodes) {
    if (isOutside(node)) {
      outside.push(node);
    } else {
      scope.append(node);
    }
  }

  scope.walkRules((rule) => {
    rule.selector = toScopeSelector(rule.selector);
  });

  root.removeAll();
  root.append(...outside);

  if (scope.first !== undefined) {
    root.append(scope);
  }
};

/** Static members of the PostCSS step behind `foreignScope`. */
export class ForeignScopeCss {
  /**
   * Throws unless `name` starts with `a-z` and holds only `a-z`, `0-9` and `-`.
   */
  static readonly assertName = (name: string): void => {
    if (NAME_PATTERN.test(name)) {
      return;
    }

    throw getError({
      message: `[foreignScope] name '${name}' is not valid | Use a name that starts with a-z and holds only a-z, 0-9 and '-'`,
    });
  };

  /**
   * PostCSS step of `foreignScope`: wraps the sheet in `@scope ([data-foreign-scope="<name>"])`,
   * rewrites `:root`, `html`, `body` and `:host` to `:scope` and renames every `@keyframes` to
   * `<name>__<keyframes>` with its references. `@charset`, `@import`, `@namespace`, `@page`,
   * `@font-face`, `@property`, `@keyframes` and `@layer a, b;` stay outside the block. A sheet whose
   * top-level `@scope` is already this remote's is left as it is. A keyframes defined in another
   * file is not renamed.
   *
   * Use it directly in the `postcss.config` of a remote that does not use the ARDOR Vite plugin.
   *
   * @example
   * ```ts
   * import { foreignScopeCss } from '@venizia/ardor/vite';
   *
   * export default { plugins: [foreignScopeCss({ name: 'inventory' })] };
   * ```
   */
  static readonly plugin: PluginCreator<IForeignScopeCssOptions> = Object.assign(
    (opts?: IForeignScopeCssOptions) => {
      const name = opts?.name ?? '';
      ForeignScopeCss.assertName(name);

      const prefix = `${name}${KEYFRAMES_SEPARATOR}`;
      const params = `([${ForeignAttributes.SCOPE}="${name}"])`;

      return {
        postcssPlugin: 'ardor-foreign-scope-css',
        [ONCE_HOOK]: (root: Root, helpers: Helpers) => {
          const wrapped = root.nodes.some((node) => {
            return (
              node.type === 'atrule' &&
              node.name === 'scope' &&
              compact(node.params) === compact(params)
            );
          });

          if (wrapped) {
            return;
          }

          const renamed = renameKeyframes(root, prefix);

          if (renamed.size > 0) {
            renameReferences(root, renamed);
          }

          wrap(root, new helpers.AtRule({ name: 'scope', params }));
        },
      };
    },
    { postcss: POSTCSS_MARK },
  );
}

/**
 * The PostCSS step of `foreignScope`, for the `postcss.config` of a remote that does not use the
 * ARDOR Vite plugin. Same as `ForeignScopeCss.plugin`.
 */
export const foreignScopeCss = ForeignScopeCss.plugin;
