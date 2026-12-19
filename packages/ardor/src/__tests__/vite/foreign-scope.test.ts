import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import postcss from 'postcss';

import { foreignScope } from '#src/vite/foreign-scope.plugin';
import { foreignScopeCss } from '#src/vite/foreign-scope-css';

const run = async (css: string): Promise<string> => {
  const result = await postcss([foreignScopeCss({ name: 'inventory' })]).process(css, {
    from: undefined,
  });

  return result.css;
};

const SCOPE = '@scope ([data-foreign-scope="inventory"])';

describe('foreignScopeCss', () => {
  test('wraps the rules in a scope block of the remote name', async () => {
    const css = await run('.a { color: red; }');

    expect(css).toContain(SCOPE);
    expect(css.indexOf(SCOPE)).toBeLessThan(css.indexOf('.a'));
  });

  test('a file that has its own scope block and loose rules is wrapped for the loose rules', async () => {
    const css = await run(
      `${SCOPE} { .a { color: red; } } .leak { color: red; } @keyframes spin { to { opacity: 0; } }`,
    );

    expect(css).toContain('inventory__spin');
    expect(css.indexOf(SCOPE)).toBeLessThan(css.indexOf('.leak'));
    expect(css).toContain(`${SCOPE} { .a { color: red; } }`);
    expect(css.split(SCOPE)).toHaveLength(3);
    expect(css.slice(css.indexOf('.a {') + 20)).toContain('.leak');
  });

  test('a loose rule before an own scope block stays before it', async () => {
    const css = await run(`.a { color: red; } ${SCOPE} { .a { color: blue; } }`);
    const own = css.indexOf(`${SCOPE} { .a { color: blue; } }`);

    expect(own).toBeGreaterThan(0);
    expect(css.indexOf('color: red')).toBeLessThan(own);
  });

  test('a file that is only its own scope block is left as it is', async () => {
    const source = `${SCOPE} { .a { color: red; } }`;

    const result = await run(source);
    expect(result).toBe(source);
  });

  test('rewrites :root, html and body to :scope', async () => {
    const css = await run(':root { --x: 1; } html, body { margin: 0; } html body .a { top: 0; }');

    expect(css).toContain(':scope { --x: 1; }');
    expect(css).toContain(':scope, :scope { margin: 0; }');
    expect(css).toContain(':scope .a');
    expect(css).not.toContain(':scope :scope');
    expect(css).not.toContain(':root');
  });

  test('folds html > body into one :scope', async () => {
    const css = await run('html > body .a { top: 0; }');

    expect(css).toContain(':scope .a');
    expect(css).not.toContain(':scope >');
  });

  test('does not rewrite html or body inside an attribute selector or a string', async () => {
    const css = await run('[title="a body"] body, a[href=" html"] { top: 0; }');

    expect(css).toContain('[title="a body"] :scope');
    expect(css).toContain('a[href=" html"]');
  });

  test('keeps a class that only starts with body or html', async () => {
    const css = await run('.body-wrap, .html { top: 0; }');

    expect(css).toContain('.body-wrap, .html');
  });

  test('renames keyframes and every reference in animation, animation-name and custom properties', async () => {
    const css = await run(
      '@keyframes spin { to { opacity: 1; } } .a { animation: spin 1s; animation-name: spin; --a: spin; }',
    );

    expect(css).toContain('@keyframes inventory__spin');
    expect(css).toContain('animation: inventory__spin 1s');
    expect(css).toContain('animation-name: inventory__spin');
    expect(css).toContain('--a: inventory__spin');
  });

  test('keeps charset, import, font-face, property, keyframes and a layer statement outside the scope', async () => {
    const css = await run(
      '@charset "utf-8"; @import url(a.css); @layer base, theme; @font-face { font-family: F; } @property --p { syntax: "<number>"; inherits: false; initial-value: 0; } @keyframes k { to { top: 0; } } .a { top: 0; }',
    );
    const scopeAt = css.indexOf(SCOPE);

    const outside = [
      '@charset',
      '@import',
      '@layer base, theme;',
      '@font-face',
      '@property',
      '@keyframes',
    ];

    for (const text of outside) {
      expect(css.indexOf(text)).toBeGreaterThanOrEqual(0);
      expect(css.indexOf(text)).toBeLessThan(scopeAt);
    }
  });

  test('does not wrap or rename a second time', async () => {
    const once = await run('@keyframes k { to { top: 0; } } .a { animation: k 1s; }');
    const twice = await run(once);

    expect(twice).toBe(once);
    expect(once.split('@scope').length).toBe(2);
  });

  test('rejects an invalid name when the step is created', () => {
    expect(() => {
      return foreignScopeCss({ name: '1a' });
    }).toThrow('[foreignScope]');
  });

  test('rewrites :host to :scope', async () => {
    const css = await run(':host { color: red; }');

    expect(css).toContain(':scope');
    expect(css).not.toContain(':host');
  });

  test('renames a prefixed -webkit-keyframes and keeps it outside the scope', async () => {
    const css = await run(
      '@-webkit-keyframes spin { to { top: 0; } } .a { -webkit-animation: spin 1s; }',
    );

    expect(css).toContain('@-webkit-keyframes inventory__spin');
    expect(css).toContain('-webkit-animation: inventory__spin 1s');
    expect(css.indexOf('@-webkit-keyframes')).toBeLessThan(css.indexOf(SCOPE));
  });

  test('renames a keyframes inside @media and leaves it in place', async () => {
    const css = await run(
      '@media (min-width: 1px) { @keyframes spin { to { top: 0; } } .a { animation: spin 1s; } }',
    );

    expect(css).toContain('@keyframes inventory__spin');
    expect(css).toContain('animation: inventory__spin 1s');
    expect(css.indexOf('@media')).toBeGreaterThan(css.indexOf(SCOPE));
    expect(css.indexOf('@keyframes')).toBeGreaterThan(css.indexOf('@media'));
  });

  test('wraps a block @layer inside the scope', async () => {
    const css = await run('@layer x { .a { top: 0; } }');

    expect(css.indexOf('@layer x')).toBeGreaterThan(css.indexOf(SCOPE));
  });

  test('wraps a user @scope of another selector like a normal rule', async () => {
    const css = await run('@scope (.card) { .a { top: 0; } }');

    expect(css).toContain(SCOPE);
    expect(css.indexOf('@scope (.card)')).toBeGreaterThan(css.indexOf(SCOPE));
  });

  test('keeps @namespace and @page outside the scope', async () => {
    const css = await run(
      '@namespace svg url(http://www.w3.org/2000/svg); @page { margin: 0; } .a { top: 0; }',
    );
    const scopeAt = css.indexOf(SCOPE);

    expect(css.indexOf('@namespace')).toBeGreaterThanOrEqual(0);
    expect(css.indexOf('@namespace')).toBeLessThan(scopeAt);
    expect(css.indexOf('@page')).toBeGreaterThanOrEqual(0);
    expect(css.indexOf('@page')).toBeLessThan(scopeAt);
  });

  test('renames a quoted keyframes name and its quoted reference', async () => {
    const css = await run('@keyframes "spin" { to { top: 0; } } .a { animation-name: "spin"; }');

    expect(css).toContain('@keyframes inventory__spin');
    expect(css).toContain('animation-name: inventory__spin');
  });

  test('leaves a url and a path in a custom property alone', async () => {
    const css = await run(
      '@keyframes spin { to { top: 0; } } .a { --img: url(spin.png); --path: /spin; --n: spin; }',
    );

    expect(css).toContain('url(spin.png)');
    expect(css).toContain('--path: /spin');
    expect(css).toContain('--n: inventory__spin');
  });

  test('emits no scope block for a sheet with only outside rules', async () => {
    const css = await run('@import url(a.css);');

    expect(css).not.toContain('@scope');
  });
});

describe('foreignScope', () => {
  const transform = async (id: string, code = 'html { margin: 0; }') => {
    const plugin = foreignScope({ name: 'inventory' });
    const hook = plugin.transform;
    const handler = typeof hook === 'function' ? hook : hook?.handler;

    if (handler === undefined) {
      return undefined;
    }

    const result = await Reflect.apply(handler, undefined, [
      code,
      id,
      { attributes: {}, moduleType: 'css' },
    ]);

    if (result === undefined || result === null || typeof result === 'string') {
      return undefined;
    }

    return { code: String(result.code), map: result.map };
  };

  test('is named ardor:foreign-scope', () => {
    expect(foreignScope({ name: 'inventory' }).name).toBe('ardor:foreign-scope');
  });

  test('scopes the code of a .css id', async () => {
    const result = await transform('/src/app.css');

    expect(result?.code).toContain(SCOPE);
    expect(String(result?.map)).toContain('"mappings"');
  });

  test('scopes a stylesheet id that carries a query', async () => {
    const result = await transform('/src/app.css?direct');

    expect(result).toBeDefined();
  });

  test('skips an id that is not a stylesheet', async () => {
    const result2 = await transform('/src/app.ts');
    expect(result2).toBeUndefined();
  });

  test('skips a ?url and a ?raw stylesheet id', async () => {
    const result3 = await transform('/src/app.css?url');
    expect(result3).toBeUndefined();
    const result4 = await transform('/src/app.css?raw');
    expect(result4).toBeUndefined();
    const result5 = await transform('/src/app.css?inline&raw');
    expect(result5).toBeUndefined();
  });

  test('does not wrap a sheet twice when the hook runs on its own output', async () => {
    const first = await transform('/src/app.css');
    const second = await transform('/src/app.css', first?.code);

    expect(second?.code).toBe(first?.code);
  });

  test('rejects an empty name or a name with other characters', () => {
    const invalid = ['', 'Inventory', 'a b', 'a"]', '1inventory', '-inventory', '_inventory'];

    for (const name of invalid) {
      expect(() => {
        return foreignScope({ name });
      }).toThrow('[foreignScope]');
    }
  });

  test('is a normal plugin, not a post plugin', () => {
    expect(foreignScope({ name: 'inventory' }).enforce).toBeUndefined();
  });

  test('does not import postcss at runtime at the top of its modules', () => {
    const files = ['foreign-scope.plugin.ts', 'foreign-scope-css.ts'];

    for (const name of files) {
      const source = readFileSync(join(import.meta.dir, '..', '..', 'vite', name), 'utf8');

      expect(source).not.toMatch(/^import (?!type)[^\n]*from 'postcss'/m);
    }
  });

  test('rejects a name that starts with a digit', () => {
    expect(() => {
      return foreignScope({ name: '1a' });
    }).toThrow('[foreignScope]');
  });

  test('accepts a name of a-z, 0-9, an underscore and a dash', () => {
    expect(() => {
      return foreignScope({ name: 'inventory_2-b' });
    }).not.toThrow();
  });
});
