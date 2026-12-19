import type { AtRule, ChildNode, PluginCreator, Root } from 'postcss';

import { ForeignAttributes, ForeignName } from '../foreign/wire/common/constants/index.ts';

/** The options of the PostCSS step `foreignScopeCss`. */
export interface IForeignScopeCssOptions {
  /**
   * The remote's name: the value of the `data-foreign-scope` attribute its container carries.
   * Starts with `a-z`, then only `a-z`, `0-9`, `_` and `-`.
   */
  name: string;
}

const KEYFRAMES_PATTERN = /keyframes$/;

const ANIMATION_PROPERTY_PATTERN = /^(-\w+-)?animation(-name)?$/;

const VALUE_TOKEN_PATTERN = /url\([^)]*\)|"[^"]*"|'[^']*'|[\w./-]+/g;

const QUOTES_PATTERN = /^["']|["']$/g;

const WHITESPACE_PATTERN = /\s+/g;

const PROTECTED_START_PATTERN = /^["'[]/;

const ROOT_OR_ELEMENT_PATTERN =
  /"[^"]*"|'[^']*'|\[[^\]]*\]|:root|:host(?![\w-(])|(?:^|[\s,>+~(])(?:html|body)(?![\w-])/g;

const SCOPE_FOLD_PATTERN =
  /"[^"]*"|'[^']*'|\[[^\]]*\]|:scope(?:\s*>\s*:scope|\s+:scope)+(?![\w-])/g;

const ELEMENT_NAME_PATTERN = /(html|body)$/;

const KEYFRAMES_SEPARATOR = '__';

const OUTSIDE_AT_RULES = new Set([
  'charset',
  'import',
  'namespace',
  'page',
  'font-face',
  'property',
]);

const isOutside = (opts: { node: ChildNode }): boolean => {
  const { node } = opts;

  if (node.type !== 'atrule') {
    return false;
  }

  if (OUTSIDE_AT_RULES.has(node.name) || KEYFRAMES_PATTERN.test(node.name)) {
    return true;
  }

  return node.name === 'layer' && node.nodes === undefined;
};

const toScopeSelector = (opts: { selector: string }): string => {
  return opts.selector
    .replace(ROOT_OR_ELEMENT_PATTERN, (match) => {
      if (PROTECTED_START_PATTERN.test(match)) {
        return match;
      }

      if (match.startsWith(':')) {
        return ':scope';
      }

      return match.replace(ELEMENT_NAME_PATTERN, ':scope');
    })
    .replace(SCOPE_FOLD_PATTERN, (match) => {
      return match.startsWith(':scope') ? ':scope' : match;
    });
};

const compact = (opts: { text: string }): string => {
  return opts.text.replace(WHITESPACE_PATTERN, '');
};

const renameKeyframes = (opts: { root: Root; prefix: string }): Map<string, string> => {
  const { root, prefix } = opts;
  const renamed = new Map<string, string>();

  root.walkAtRules(KEYFRAMES_PATTERN, (rule: AtRule) => {
    const original = rule.params.trim().replace(QUOTES_PATTERN, '');
    const next = original.startsWith(prefix) ? original : `${prefix}${original}`;
    renamed.set(original, next);
    rule.params = next;
  });

  return renamed;
};

const renameValue = (opts: {
  value: string;
  renamed: Map<string, string>;
  isAnimation: boolean;
}): string => {
  const { value, renamed, isAnimation } = opts;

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

const renameReferences = (opts: { root: Root; renamed: Map<string, string> }): void => {
  const { root, renamed } = opts;

  root.walkDecls((decl) => {
    const isAnimation = ANIMATION_PROPERTY_PATTERN.test(decl.prop);

    if (!isAnimation && !decl.prop.startsWith('--')) {
      return;
    }

    decl.value = renameValue({ value: decl.value, renamed, isAnimation });
  });
};

const wrap = (opts: {
  root: Root;
  makeScope: () => AtRule;
  isKept: (node: ChildNode) => boolean;
}): void => {
  const { root, makeScope, isKept } = opts;
  const outside: ChildNode[] = [];
  const sequence: ChildNode[] = [];
  const nodes = [...root.nodes];
  const created: AtRule[] = [];
  let open: AtRule | undefined;

  for (const node of nodes) {
    if (isOutside({ node })) {
      outside.push(node);
    } else if (isKept(node)) {
      sequence.push(node);
      open = undefined;
    } else {
      if (open === undefined) {
        open = makeScope();
        created.push(open);
        sequence.push(open);
      }

      open.append(node);
    }
  }

  for (const block of created) {
    block.walkRules((rule) => {
      rule.selector = toScopeSelector({ selector: rule.selector });
    });
  }

  root.removeAll();
  root.append(...outside, ...sequence);
};

/**
 * PostCSS step of `foreignScope`: wraps the sheet in `@scope ([data-foreign-scope="<name>"])`,
 * rewrites `:root`, `html`, `body` and `:host` to `:scope` (`html > body` and `html body` become one
 * `:scope`; text inside quotes and `[...]` is left as it is) and renames every `@keyframes` to
 * `<name>__<keyframes>` with its references. `@charset`, `@import`, `@namespace`, `@page`,
 * `@font-face`, `@property`, `@keyframes` and `@layer a, b;` stay outside the block. A top-level `@scope` that is already this
 * remote's stays as it is, in its place among the other rules; a sheet made of it alone is left untouched.
 *
 * A keyframes is renamed with the uses of it that are in the same file; a use in another file keeps
 * the old name and no longer finds it.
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
export const foreignScopeCss: PluginCreator<IForeignScopeCssOptions> = (opts) => {
  const name = opts?.name ?? '';
  ForeignName.assert({ name, scope: 'foreignScope' });

  const prefix = `${name}${KEYFRAMES_SEPARATOR}`;
  const params = `([${ForeignAttributes.SCOPE}="${name}"])`;

  return {
    postcssPlugin: 'ardor-foreign-scope-css',
    // oxlint-disable-next-line @typescript-eslint/naming-convention -- PostCSS requires the hook name `Once`
    Once: (root, helpers) => {
      const isOwnScope = (node: ChildNode): boolean => {
        return (
          node.type === 'atrule' &&
          node.name === 'scope' &&
          compact({ text: node.params }) === compact({ text: params })
        );
      };

      const inside = root.nodes.filter((node) => {
        return node.type !== 'comment' && !isOutside({ node });
      });

      if (inside.length > 0 && inside.every(isOwnScope)) {
        return;
      }

      const renamed = renameKeyframes({ root, prefix });

      if (renamed.size > 0) {
        renameReferences({ root, renamed });
      }

      wrap({
        root,
        makeScope: () => {
          return new helpers.AtRule({ name: 'scope', params });
        },
        isKept: isOwnScope,
      });
    },
  };
};

foreignScopeCss.postcss = true;
