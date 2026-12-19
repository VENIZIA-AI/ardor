import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript';

import { NamespaceTransform } from '#src/codemod/namespace/transform';

const run = (text: string, opts: { hooks?: boolean; fileName?: string } = {}) => {
  return NamespaceTransform.run({
    ts,
    fileName: opts.fileName ?? 'sample.ts',
    text,
    hooks: opts.hooks ?? false,
  });
};

describe('NamespaceTransform: functions', () => {
  test('moves a function to its class, in the import and at every use', () => {
    const result = run(
      [
        "import { getRuntimeConfig, other } from '@venizia/ardor-kernel';",
        '',
        'export const keep = (items: Array<number | undefined>) => items.filter(getRuntimeConfig);',
        'export const one = getRuntimeConfig(1);',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { other, RuntimeConfig } from '@venizia/ardor-kernel';",
        '',
        'export const keep = (items: Array<number | undefined>) => items.filter(RuntimeConfig.get);',
        'export const one = RuntimeConfig.get(1);',
        '',
      ].join('\n'),
    );
    expect(result.renamed).toBe(2);
    expect(result.findings).toEqual([]);
  });

  test('maps each function to its own class member', () => {
    const result = run(
      [
        'import {',
        '  createAppDispatch,',
        '  createAppSelectors,',
        '  getRuntimeConfig,',
        '  hasPendingFeatureMessages,',
        '  loadFeatureMessages,',
        '  resolveApplicationProviders,',
        "} from '@venizia/ardor';",
        '',
        'const a = [createAppDispatch, createAppSelectors, getRuntimeConfig];',
        'const b = [hasPendingFeatureMessages, loadFeatureMessages, resolveApplicationProviders];',
        '',
      ].join('\n'),
    );

    // A multi-line import stays multi-line, one name per line, in the order the old names came.
    expect(result.text).toBe(
      [
        'import {',
        '  DispatchHook,',
        '  SelectorHook,',
        '  RuntimeConfig,',
        '  Feature,',
        '  ApplicationProvider,',
        "} from '@venizia/ardor';",
        '',
        'const a = [DispatchHook.create, SelectorHook.create, RuntimeConfig.get];',
        'const b = [Feature.hasPendingMessages, Feature.loadMessages, ApplicationProvider.resolve];',
        '',
      ].join('\n'),
    );
  });

  test('keeps an import of the class that is already there, once', () => {
    const result = run(
      [
        "import { Feature, hasPendingFeatureMessages, loadFeatureMessages } from '@venizia/ardor-admin';",
        '',
        'export const x = [hasPendingFeatureMessages, loadFeatureMessages, Feature];',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { Feature } from '@venizia/ardor-admin';",
        '',
        'export const x = [Feature.hasPendingMessages, Feature.loadMessages, Feature];',
        '',
      ].join('\n'),
    );
  });

  test('follows an aliased import and a shorthand property', () => {
    const result = run(
      [
        "import { getRuntimeConfig as config, loadFeatureMessages } from '@venizia/ardor-kernel';",
        '',
        'export const a = config({ key: "X" });',
        'export const b = { loadFeatureMessages };',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('RuntimeConfig.get({ key: "X" })');
    expect(result.text).toContain('{ loadFeatureMessages: Feature.loadMessages }');
    expect(result.text).toContain(
      "import { RuntimeConfig, Feature } from '@venizia/ardor-kernel';",
    );
  });

  test('does not touch a property, a member or a key with the same name', () => {
    const result = run(
      [
        "import { getRuntimeConfig } from '@venizia/ardor-kernel';",
        '',
        'export const a = { getRuntimeConfig: 1 };',
        'export const b = a.getRuntimeConfig;',
        'export const c = getRuntimeConfig(b);',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('{ getRuntimeConfig: 1 }');
    expect(result.text).toContain('a.getRuntimeConfig;');
    expect(result.text).toContain('RuntimeConfig.get(b)');
    expect(result.renamed).toBe(1);
  });

  test('leaves the same name from another package alone', () => {
    const text =
      "import { getRuntimeConfig } from 'lodash-like';\nexport const a = getRuntimeConfig(1);\n";

    expect(run(text).text).toBe(text);
  });

  test('is idempotent', () => {
    const once = run(
      "import { getRuntimeConfig } from '@venizia/ardor';\nexport const a = getRuntimeConfig(1);\n",
    );

    expect(run(once.text).text).toBe(once.text);
    expect(run(once.text).renamed).toBe(0);
  });

  test('leaves an unused import as it is', () => {
    const text = "import { getRuntimeConfig } from '@venizia/ardor';\nexport const a = 1;\n";

    expect(run(text).text).toBe(text);
  });
});

describe('NamespaceTransform: what it leaves for the owner', () => {
  test('a name the file also declares', () => {
    const text = [
      "import { getRuntimeConfig } from '@venizia/ardor-kernel';",
      '',
      'export const run = (getRuntimeConfig: boolean) => getRuntimeConfig;',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.name).toBe('getRuntimeConfig');
    expect(result.findings[0]?.line).toBe(1);
  });

  test('a class name already taken by something else', () => {
    const text = [
      "import { getRuntimeConfig } from '@venizia/ardor-kernel';",
      "import { RuntimeConfig } from './mine';",
      '',
      'export const a = [getRuntimeConfig, RuntimeConfig];',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('already taken');
  });

  test('a class imported as a type only', () => {
    const text = [
      "import { getRuntimeConfig } from '@venizia/ardor-kernel';",
      "import type { RuntimeConfig } from '@venizia/ardor-kernel';",
      '',
      'export const a = getRuntimeConfig(1);',
      '',
    ].join('\n');

    expect(run(text).text).toBe(text);
    expect(run(text).findings[0]?.reason).toContain('type only');
  });

  test('a re-export by name', () => {
    const result = run(
      [
        "import { getRuntimeConfig } from '@venizia/ardor-kernel';",
        '',
        'export { getRuntimeConfig };',
        'export const a = getRuntimeConfig(1);',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return finding.reason;
      }),
    ).toEqual([expect.stringContaining('re-exported by name')]);
    // The call is still rewritten; only the re-export is left.
    expect(result.text).toContain('RuntimeConfig.get(1)');
  });
});

describe('NamespaceTransform: hooks', () => {
  const SOURCE = [
    "import { useRepository, type TUseTranslateFn } from '@venizia/ardor';",
    '',
    'export const Orders = () => useRepository({ key: "repositories.Orders" });',
    '',
  ].join('\n');

  test('does nothing to a hook without --hooks', () => {
    expect(run(SOURCE).text).toBe(SOURCE);
  });

  test('moves a hook imported from the umbrella to Ardor.useX', () => {
    const result = run(SOURCE, { hooks: true });

    expect(result.text).toBe(
      [
        "import { type TUseTranslateFn, Ardor } from '@venizia/ardor';",
        '',
        'export const Orders = () => Ardor.useRepository({ key: "repositories.Orders" });',
        '',
      ].join('\n'),
    );
  });

  test('never moves a hook imported from the react or admin package', () => {
    const react =
      "import { useRepository } from '@venizia/ardor-react';\nexport const a = useRepository;\n";
    const admin =
      "import { useTranslate } from '@venizia/ardor-admin';\nexport const a = useTranslate;\n";

    expect(run(react, { hooks: true }).text).toBe(react);
    expect(run(admin, { hooks: true }).text).toBe(admin);
  });

  test('moves only the umbrella import of a file that also uses a package alone', () => {
    const result = run(
      [
        "import { useService } from '@venizia/ardor-react';",
        "import { useRepository } from '@venizia/ardor';",
        '',
        'export const a = [useService, useRepository];',
        '',
      ].join('\n'),
      { hooks: true },
    );

    expect(result.text).toContain('[useService, Ardor.useRepository]');
    expect(result.text).toContain("import { useService } from '@venizia/ardor-react';");
  });

  test('works in a .tsx file with a JSX attribute of the same name', () => {
    const result = run(
      [
        "import { useDebounce } from '@venizia/ardor';",
        '',
        'export const Box = () => {',
        '  const { debouncedValue } = useDebounce({ value: 1, delay: 5 });',
        '',
        '  return <input useDebounce={debouncedValue} />;',
        '};',
        '',
      ].join('\n'),
      { hooks: true, fileName: 'sample.tsx' },
    );

    expect(result.text).toContain('Ardor.useDebounce({ value: 1, delay: 5 })');
    expect(result.text).toContain('<input useDebounce={debouncedValue} />');
  });
});

describe('NamespaceTransform: types that became plain types', () => {
  test('rewrites the type and drops a type-only import', () => {
    const result = run(
      [
        "import type { NumberIdType, StringIdType } from '@venizia/ardor-kernel';",
        '',
        'export interface IRow {',
        '  id: NumberIdType;',
        '  name: StringIdType;',
        '}',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      ['export interface IRow {', '  id: number;', '  name: string;', '}', ''].join('\n'),
    );
    expect(result.renamed).toBe(2);
  });

  test('keeps the exact old definition of NullableType and wraps it where a union needs parentheses', () => {
    const result = run(
      [
        "import { type NullableType, other } from '@venizia/ardor';",
        '',
        'export type A = string | NullableType;',
        'export type B = NullableType[];',
        'export type C = Array<NullableType>;',
        'export const keep = other;',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { other } from '@venizia/ardor';",
        '',
        'export type A = string | undefined | null | void;',
        'export type B = (undefined | null | void)[];',
        'export type C = Array<undefined | null | void>;',
        'export const keep = other;',
        '',
      ].join('\n'),
    );
  });

  test('leaves a type of the same name from another package alone', () => {
    const text = "import type { NumberIdType } from './mine';\nexport type A = NumberIdType;\n";

    expect(run(text).text).toBe(text);
  });
});

describe('NamespaceTransform: the IGNIS types ARDOR re-exports', () => {
  test('renames the IHttp and THttp types at an import from the repository entries', () => {
    const result = run(
      [
        "import { type IHttpDataSourceSettings, type THttpBody } from '@venizia/ardor/repository';",
        '',
        'export type A = IHttpDataSourceSettings;',
        'export type B = THttpBody;',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('type IHTTPDataSourceSettings');
    expect(result.text).toContain('type THTTPBody');
    expect(result.text).toContain('export type A = IHTTPDataSourceSettings;');
    expect(result.text).toContain('export type B = THTTPBody;');
    expect(result.text).not.toMatch(/IHttp|THttp/);
  });
});

describe('NamespaceTransform: ISendResponse', () => {
  test('renames the import and every use to INetworkResponse, generics and indexes included', () => {
    const result = run(
      [
        "import { type ISendResponse, type ISendParams } from '@venizia/ardor';",
        '',
        'export type A = ISendResponse<number>;',
        "export type B = ISendResponse['data'];",
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { type ISendParams, type INetworkResponse } from '@venizia/ardor';",
        '',
        'export type A = INetworkResponse<number>;',
        "export type B = INetworkResponse['data'];",
        '',
      ].join('\n'),
    );
  });

  test('renames a use in extends and implements', () => {
    const result = run(
      [
        "import type { ISendResponse } from '@venizia/ardor';",
        'export interface Mine extends ISendResponse<number> {}',
        'export class Impl implements ISendResponse<string> {}',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import type { INetworkResponse } from '@venizia/ardor';",
        'export interface Mine extends INetworkResponse<number> {}',
        'export class Impl implements INetworkResponse<string> {}',
        '',
      ].join('\n'),
    );
  });

  test('imports INetworkResponse once for two imports of ISendResponse', () => {
    const result = run(
      [
        "import type { ISendResponse } from '@venizia/ardor-kernel';",
        "import { type ISendResponse as Other } from '@venizia/ardor';",
        'export type A = [ISendResponse, Other];',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import type { INetworkResponse } from '@venizia/ardor-kernel';",
        'export type A = [INetworkResponse, INetworkResponse];',
        '',
      ].join('\n'),
    );
  });

  test('lists it when the file already declares INetworkResponse itself', () => {
    const text = [
      "import type { ISendResponse } from '@venizia/ardor';",
      'type INetworkResponse = number;',
      'export type A = ISendResponse;',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(
      result.findings.map((finding) => {
        return finding.name;
      }),
    ).toEqual(['ISendResponse']);
  });
});

const SHADOWED_TYPE_RENAMES: Array<[string, string]> = [
  ['IAuthUser', 'IStoredAuthUser'],
  ['IArdorArtifactIndex', 'IArtifactIndex'],
  ['IApplication', 'IArdorApplicationProps'],
  ['IReactAdminDataProvider', 'TReactAdminDataProvider'],
  ['IReactAdminAuthProvider', 'TReactAdminAuthProvider'],
  ['ValueOf', 'TValueOf'],
  ['ValueOrPromise', 'TValueOrPromise'],
];

describe('NamespaceTransform: the renamed types', () => {
  test.each(SHADOWED_TYPE_RENAMES)('renames %s from an ARDOR package to %s', (before, after) => {
    const result = run(
      [
        `import type { ${before} } from '@venizia/ardor';`,
        `export type A = Array<${before}>;`,
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        `import type { ${after} } from '@venizia/ardor';`,
        `export type A = Array<${after}>;`,
        '',
      ].join('\n'),
    );
    expect(result.findings).toEqual([]);
  });

  test.each(SHADOWED_TYPE_RENAMES)('leaves %s of IGNIS as it is', (before) => {
    const text = [
      `import type { ${before} } from '@venizia/ignis-kernel';`,
      "import { ArdorApplication } from '@venizia/ardor';",
      `export type A = ${before};`,
      'export const shell = ArdorApplication;',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.renamed).toBe(0);
    expect(result.findings).toEqual([]);
  });

  test('renames the ARDOR import and keeps the IGNIS one of the same name in one file', () => {
    const result = run(
      [
        "import type { IApplication as ShellProps } from '@venizia/ardor';",
        "import type { IApplication } from '@venizia/ignis-kernel';",
        'export type A = [ShellProps, IApplication];',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import type { IArdorApplicationProps } from '@venizia/ardor';",
        "import type { IApplication } from '@venizia/ignis-kernel';",
        'export type A = [IArdorApplicationProps, IApplication];',
        '',
      ].join('\n'),
    );
  });

  test('leaves IdType and IApplicationInfo, which keep their names', () => {
    const text = [
      "import type { IApplicationInfo, IdType } from '@venizia/ardor';",
      'export type A = [IApplicationInfo, IdType];',
      '',
    ].join('\n');

    expect(run(text).text).toBe(text);
  });
});

describe('NamespaceTransform: removed with no replacement', () => {
  test('lists a destructured offset and filter["offset"] in a file that imports the list filter', () => {
    const result = run(
      [
        "import type { IListFilter } from '@venizia/ardor';",
        'export const a = (f: IListFilter) => { const { offset } = f; return offset; };',
        "export const b = (f: IListFilter) => f['offset'];",
        'export const c = () => { const [offset, setOffset] = useState(0); return [offset, setOffset]; };',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['.offset', 2],
      ['.offset', 3],
    ]);
  });

  test('lists .offset in a file that imports the list filter, and not elsewhere', () => {
    const filter = [
      "import type { IListFilter } from '@venizia/ardor';",
      'export const a = (f: IListFilter) => f.offset;',
      'export const b: IListFilter = { where: {}, offset: 5 };',
      '',
    ].join('\n');
    const other =
      "import { App } from '@venizia/ardor';\nexport const a = (f: { offset: number }) => f.offset;\n";

    expect(
      run(filter).findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['.offset', 2],
      ['.offset', 3],
    ]);
    expect(run(other).findings).toEqual([]);
  });

  test('lists a removed export at its import and changes nothing', () => {
    const text = [
      "import { AuthRecovery, HeaderConstants, isEditableTarget, type ISyncFC, type TDataCount } from '@venizia/ardor';",
      '',
      'export const a = [AuthRecovery, HeaderConstants, isEditableTarget];',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(
      result.findings.map((finding) => {
        return finding.name;
      }),
    ).toEqual(['AuthRecovery', 'HeaderConstants', 'isEditableTarget', 'ISyncFC', 'TDataCount']);
    expect(
      result.findings.every((finding) => {
        return finding.reason.startsWith('removed:');
      }),
    ).toBe(true);
  });

  test('lists the removed hooks useSizer and useInjectableContainer at their import', () => {
    const text = [
      "import { useInjectableContainer, useSizer } from '@venizia/ardor';",
      '',
      'export const a = [useInjectableContainer, useSizer];',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(
      result.findings.map((finding) => {
        return finding.name;
      }),
    ).toEqual(['useInjectableContainer', 'useSizer']);
  });

  test('lists toError of the 0.4.8 ResponseReader and of NetworkResponseReader', () => {
    const result = run(
      [
        "import { ResponseReader, NetworkResponseReader } from '@venizia/ardor-kernel';",
        '',
        'export const a = ResponseReader.toError({ response });',
        'export const b = NetworkResponseReader.toError({ response });',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['ResponseReader.toError', 3],
      ['NetworkResponseReader.toError', 4],
    ]);
    expect(result.findings[0]?.reason).toContain('NetworkResponseReader.ERROR_ROOT_KEY');
  });

  test('lists the removed static members with their line', () => {
    const result = run(
      [
        "import { App } from '@venizia/ardor-kernel';",
        '',
        'export const locale = App.DEFAULT_LOCALE;',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([['App.DEFAULT_LOCALE', 3]]);
  });

  test('lists ValueUtility.isObject, ValueUtility.isValidDate and the bare isObject at their line', () => {
    const result = run(
      [
        "import { isObject, ValueUtility } from '@venizia/ardor-kernel';",
        '',
        'export const a = ValueUtility.isObject({ value: 1 });',
        'export const b = ValueUtility.isValidDate({ value: 1 });',
        'export const c = isObject;',
        '',
      ].join('\n'),
    );

    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['isObject', 1],
      ['ValueUtility.isObject', 3],
      ['ValueUtility.isValidDate', 4],
    ]);
    expect(result.findings[0]?.reason).toBe(
      'removed: write typeof value === "object" && value !== null && !Array.isArray(value)',
    );
    expect(result.findings[2]?.reason).toBe(
      'removed: write !Number.isNaN(new Date(value).valueOf())',
    );
    expect(
      result.findings.every((finding) => {
        return !finding.reason.includes('nothing in ARDOR');
      }),
    ).toBe(true);
  });

  test('does not list a member of a class imported from elsewhere', () => {
    const result = run(
      "import { App } from './mine';\nimport { x } from '@venizia/ardor';\nexport const a = [App.DEFAULT_LOCALE, x];\n",
    );

    expect(result.findings).toEqual([]);
  });
});
