import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript';

import { DurationTransform } from '#src/codemod/namespace/duration.transform';
import { Migration } from '#src/codemod/namespace/migration';

const run = (text: string) => {
  return DurationTransform.run({ ts, fileName: 'sample.ts', text, hooks: false });
};

const IMPORT = "import { DurationUnits } from '@venizia/ignis-helpers/common';";

const MS = 'unit: DurationUnits.MILLISECOND';

describe('DurationTransform: milliseconds become a duration', () => {
  test.each([
    ['useCopyToClipboard', 'resetMs: 2000', `reset: { value: 2000, ${MS} }`],
    ['useStoredState', 'writeDelayMs: delay', `writeDelay: { value: delay, ${MS} }`],
    ['useStoredState', 'writeDelayMs', `writeDelay: { value: writeDelayMs, ${MS} }`],
    ['useDebounce', 'delay: 400', `delay: { value: 400, ${MS} }`],
    ['useAutosave', 'interval: 2 * 1000', `interval: { value: 2 * 1000, ${MS} }`],
  ])('%s: %s', (hook, before, after) => {
    const result = run(
      `import { ${hook} } from '@venizia/ardor';\n\nexport const a = ${hook}({ key, ${before} });\n`,
    );

    expect(result.text).toBe(
      `import { ${hook} } from '@venizia/ardor';\n${IMPORT}\n\nexport const a = ${hook}({ key, ${after} });\n`,
    );
    expect(result.renamed).toBe(1);
    expect(result.findings).toEqual([]);
  });

  test('a hook of the Ardor namespace and a hook from the react package', () => {
    const result = run(
      [
        "import { Ardor } from '@venizia/ardor';",
        "import { useAutosave } from '@venizia/ardor-react';",
        '',
        'export const a = Ardor.useDebounce({ value, delay: 400 });',
        'export const b = useAutosave({ data, onSave, interval: 2000 });',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain(`delay: { value: 400, ${MS} }`);
    expect(result.text).toContain(`interval: { value: 2000, ${MS} }`);
    expect(result.renamed).toBe(2);
  });

  test('adds the unit to an import of the helpers that is already there, once', () => {
    const result = run(
      [
        "import { useDebounce } from '@venizia/ardor';",
        "import { type IDuration } from '@venizia/ignis-helpers/common';",
        '',
        'export const a = useDebounce({ value, delay: 400 });',
        'export const b = useDebounce({ value, delay: 800 });',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain(
      "import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';",
    );
    expect(result.text.match(/DurationUnits,/g)?.length).toBe(1);
    expect(result.renamed).toBe(2);
  });

  test('does not add the import again when it is there', () => {
    const text = [
      "import { useDebounce } from '@venizia/ardor';",
      `${IMPORT}`,
      '',
      'export const a = useDebounce({ value, delay: 400 });',
      '',
    ].join('\n');

    expect(run(text).text).toBe(text.replace('delay: 400', `delay: { value: 400, ${MS} }`));
  });

  test('is idempotent', () => {
    const once = run(
      "import { useDebounce } from '@venizia/ardor';\nexport const a = useDebounce({ value, delay: 400 });\n",
    );

    expect(run(once.text).text).toBe(once.text);
    expect(run(once.text).renamed).toBe(0);
  });
});

describe('DurationTransform: what it leaves for the owner', () => {
  test('a delay that is not a number may already be a duration', () => {
    const text =
      "import { useDebounce } from '@venizia/ardor';\nexport const a = useDebounce({ value, delay: WAIT });\n";
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('may already be a duration');
    expect(result.findings[0]?.line).toBe(2);
  });

  test.each(['cond ? 2000 : undefined', 'value ?? null', 'undefined'])(
    'a value that may be empty is listed, not rewritten: %s',
    (value) => {
      const text = `import { useCopyToClipboard } from '@venizia/ardor';\nexport const a = useCopyToClipboard({ resetMs: ${value} });\n`;
      const result = run(text);

      expect(result.text).toBe(text);
      expect(result.findings[0]?.reason).toContain('may be undefined or null');
      expect(result.renamed).toBe(0);
    },
  );

  test('a second run over its own output changes nothing, for each hook', () => {
    const once = run(
      [
        "import { useAutosave, useCopyToClipboard, useDebounce, useStoredState } from '@venizia/ardor';",
        '',
        'export const a = useDebounce({ value, delay: 400 });',
        'export const b = useAutosave({ data, onSave, interval: 2000 });',
        'export const c = useCopyToClipboard({ resetMs: 2000 });',
        'export const d = useStoredState({ key, writeDelayMs: 100 });',
        '',
      ].join('\n'),
    );
    const twice = run(once.text);

    expect(once.renamed).toBe(4);
    expect(twice.text).toBe(once.text);
    expect(twice.renamed).toBe(0);
    expect(twice.findings).toEqual([]);
    expect(once.text.match(/DurationUnits \}/g)?.length).toBe(1);
  });

  test('a hook call inside the option of another is not rewritten into broken text', () => {
    const text =
      "import { useCopyToClipboard, useDebounce } from '@venizia/ardor';\nexport const a = useCopyToClipboard({ resetMs: useDebounce({ value: 1, delay: 5 }).delay });\n";
    const result = run(text);

    expect(result.text).toContain(
      `reset: { value: useDebounce({ value: 1, delay: 5 }).delay, ${MS} }`,
    );
    expect(result.findings[0]?.reason).toContain('inside the option of another');
    expect(run(result.text).text.match(/DurationUnits.MILLISECOND/g)?.length).toBe(2);
  });

  test('a local that shadows the hook is left alone', () => {
    const text =
      "import { useDebounce } from '@venizia/ardor';\nexport const f = (useDebounce: Function) => useDebounce({ value, delay: 5 });\n";

    expect(run(text).text).toBe(text);
  });

  test('an aliased hook, and a spread in the options that is listed', () => {
    const result = run(
      [
        "import { useDebounce as useWait, useCopyToClipboard } from '@venizia/ardor';",
        '',
        'export const a = useWait({ value, delay: 400 });',
        'export const b = useCopyToClipboard({ ...base });',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain(`delay: { value: 400, ${MS} }`);
    expect(result.findings[0]?.reason).toContain('spread');
  });

  test('a unit imported from the root entry of the helpers is the same class', () => {
    const text =
      "import { useDebounce } from '@venizia/ardor';\nimport { DurationUnits } from '@venizia/ignis-helpers';\nexport const a = useDebounce({ value, delay: 400 });\n";
    const result = run(text);

    expect(result.text).toBe(text.replace('delay: 400', `delay: { value: 400, ${MS} }`));
    expect(result.findings).toEqual([]);
  });

  test('options held in a variable', () => {
    const text =
      "import { useDebounce } from '@venizia/ardor';\nexport const a = useDebounce(options);\n";
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('not an object literal');
  });

  test('a unit name taken by something else in the file', () => {
    const text = [
      "import { useDebounce } from '@venizia/ardor';",
      "import { DurationUnits } from './mine';",
      '',
      'export const a = useDebounce({ value, delay: 400 });',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('already taken');
  });

  test('a unit name the file also declares is taken even when the helpers import it', () => {
    const text = [
      "import { useDebounce } from '@venizia/ardor';",
      IMPORT,
      '',
      'export const a = (DurationUnits: string) => useDebounce({ value, delay: 400 });',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('already taken');
  });

  test('a type-only import of DurationUnits is not used as a value', () => {
    const text = [
      "import { useDebounce } from '@venizia/ardor';",
      "import type { DurationUnits } from '@venizia/ignis-helpers/common';",
      '',
      'export const a = useDebounce({ value, delay: 400 });',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('type-only');
  });

  test('a hook of the same name from another package', () => {
    const text =
      "import { useDebounce } from './mine';\nexport const a = useDebounce({ value, delay: 400 });\n";

    expect(run(text).text).toBe(text);
  });
});

describe('Migration: the whole chain on one file', () => {
  test('renames the repository names and the duration options together', () => {
    const result = Migration.run({
      ts,
      fileName: 'sample.ts',
      hooks: false,
      text: [
        "import { HttpRepository, type THttpBody } from '@venizia/ardor/repository';",
        "import { useCopyToClipboard } from '@venizia/ardor';",
        '',
        'export class Users extends HttpRepository {}',
        'export type TBody = THttpBody;',
        'export const copy = useCopyToClipboard({ resetMs: 2000 });',
        '',
      ].join('\n'),
    });

    expect(result.text).toContain('extends HTTPRepository');
    expect(result.text).toContain('type THTTPBody');
    expect(result.text).toContain(`reset: { value: 2000, ${MS} }`);
    expect(result.text).toContain(IMPORT);
    expect(result.findings).toEqual([]);
  });
});
