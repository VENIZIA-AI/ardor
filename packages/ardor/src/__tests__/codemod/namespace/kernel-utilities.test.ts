import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript';

import { Migration } from '#src/codemod/namespace/migration';
import { KernelUtilitiesTransform } from '#src/codemod/namespace/kernel-utilities.transform';

const run = (text: string) => {
  return KernelUtilitiesTransform.run({ ts, fileName: 'sample.ts', text, hooks: false });
};

describe('KernelUtilitiesTransform: ValueUtility and BrowserUtility', () => {
  test('rewrites a call to its check and drops the import', () => {
    const result = run(
      [
        "import { BrowserUtility, ValueUtility } from '@venizia/ardor-kernel';",
        '',
        'export const a = (x: unknown) => ValueUtility.isDefined(x);',
        'export const b = (x: unknown) => ValueUtility.isString(x);',
        'export const c = BrowserUtility.isBrowser();',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        'export const a = (x: unknown) => x != null;',
        "export const b = (x: unknown) => typeof x === 'string';",
        "export const c = typeof window !== 'undefined';",
        '',
      ].join('\n'),
    );
    expect(result.renamed).toBe(3);
    expect(result.findings).toEqual([]);
  });

  test('keeps the other names of the import and keeps an import still in use', () => {
    const result = run(
      [
        "import { other, ValueUtility } from '@venizia/ardor';",
        '',
        'export const a = ValueUtility.isDefined(other);',
        'export const b = ValueUtility.isObject({ value: other });',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('export const a = other != null;');
    expect(result.text).toContain('ValueUtility.isObject({ value: other })');
    expect(result.text).toContain("import { other, ValueUtility } from '@venizia/ardor';");
  });

  test('puts parentheses where the replacement would change the meaning', () => {
    const result = run(
      [
        "import { ValueUtility } from '@venizia/ardor';",
        '',
        'export const a = (x: unknown) => !ValueUtility.isString(x);',
        'export const b = (x?: string, y?: string) => ValueUtility.isDefined(x ?? y);',
        'export const c = (x: unknown) => ValueUtility.isString(x) && ValueUtility.isDefined(x);',
        'export const d = (x: unknown) => ValueUtility.isString(x) === true;',
        'export const e = (x: unknown) => ValueUtility.isString(ValueUtility.isDefined(x));',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain("export const a = (x: unknown) => !(typeof x === 'string');");
    expect(result.text).toContain('export const b = (x?: string, y?: string) => (x ?? y) != null;');
    expect(result.text).toContain("=> typeof x === 'string' && x != null;");
    expect(result.text).toContain("=> (typeof x === 'string') === true;");
    expect(result.text).toContain("=> typeof (x != null) === 'string';");
    expect(result.text).not.toContain('ValueUtility');
  });

  test('lists a use that is not a call, isNumber and a call with the wrong arguments', () => {
    const result = run(
      [
        "import { ValueUtility } from '@venizia/ardor';",
        '',
        'export const a = [1].filter(ValueUtility.isDefined);',
        'export const b = ValueUtility.isNumber({ value: 1 });',
        'export const c = ValueUtility.isString();',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['ValueUtility.isDefined', 3],
      ['ValueUtility.isNumber', 4],
      ['ValueUtility.isString', 5],
    ]);
    // The advice must refuse what the removed check refused: '', ' ', null and [] among them.
    expect(result.findings[1]?.reason).toContain(
      "(typeof value === 'number' || typeof value === 'string') && !Number.isNaN(Number.parseFloat(String(value))) && Number.isFinite(Number(value))",
    );
    expect(result.renamed).toBe(0);
  });

  test('leaves a name the file declares itself, and another package', () => {
    const own =
      "import { ValueUtility } from '@venizia/ardor';\nconst ValueUtility2 = 1;\nexport const run = (ValueUtility: unknown) => ValueUtility;\n";
    const other =
      "import { ValueUtility } from 'lodash-like';\nexport const a = ValueUtility.isDefined(1);\n";

    expect(run(own).text).toBe(own);
    expect(run(other).text).toBe(other);
  });
});

describe('KernelUtilitiesTransform: FileUtility', () => {
  test('renames the class in the import and at every use', () => {
    const result = run(
      [
        "import { FileUtility } from '@venizia/ardor-kernel';",
        '',
        'FileUtility.save({ blob });',
        'export const a = FileUtility.toDataUrl({ blob });',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { BrowserFile } from '@venizia/ardor-kernel';",
        '',
        'BrowserFile.save({ blob });',
        'export const a = BrowserFile.toDataURL({ blob });',
        '',
      ].join('\n'),
    );
  });

  test('keeps an alias and lists REVOKE_DELAY_MS', () => {
    const aliased = run(
      "import { FileUtility as Files } from '@venizia/ardor';\nexport const a = Files.save;\n",
    );
    const delay = run(
      "import { FileUtility } from '@venizia/ardor';\nexport const a = FileUtility.REVOKE_DELAY_MS;\n",
    );

    expect(aliased.text).toContain("import { BrowserFile as Files } from '@venizia/ardor';");
    expect(aliased.text).toContain('Files.save');
    expect(
      delay.findings.map((finding) => {
        return finding.name;
      }),
    ).toEqual(['FileUtility.REVOKE_DELAY_MS']);
  });

  test('is left alone where BrowserFile is already taken', () => {
    const text =
      "import { FileUtility } from '@venizia/ardor';\nimport { BrowserFile } from './mine';\nexport const a = [FileUtility, BrowserFile];\n";
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('already taken');
  });
});

describe('ardor codemod namespace: the removed bare names go straight to the final form', () => {
  test('isDefined, isString, isBrowser and toDataUrl', () => {
    const result = Migration.run({
      ts,
      fileName: 'sample.ts',
      hooks: false,
      text: [
        "import { isBrowser, isDefined, isString, toDataUrl } from '@venizia/ardor';",
        '',
        'export const a = isDefined(1) && isString(2) && isBrowser();',
        'export const b = toDataUrl({ blob });',
        '',
      ].join('\n'),
    });

    expect(result.text).toBe(
      [
        "import { BrowserFile } from '@venizia/ardor';",
        '',
        "export const a = 1 != null && typeof 2 === 'string' && typeof window !== 'undefined';",
        'export const b = BrowserFile.toDataURL({ blob });',
        '',
      ].join('\n'),
    );
    expect(result.findings).toEqual([]);
  });

  test('a bare name used as a value is listed at its line of the original file', () => {
    const result = Migration.run({
      ts,
      fileName: 'sample.ts',
      hooks: false,
      text: "import { isDefined } from '@venizia/ardor';\n\nexport const keep = [1].filter(isDefined);\n",
    });

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([['ValueUtility.isDefined', 3]]);
  });
});
