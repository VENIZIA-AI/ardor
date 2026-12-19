import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript';

import { ClassRenameTransform } from '#src/codemod/namespace/class-rename.transform';
import { Migration } from '#src/codemod/namespace/migration';

const run = (text: string) => {
  return ClassRenameTransform.run({ ts, fileName: 'sample.ts', text, hooks: false });
};

describe('ClassRenameTransform: a renamed class, in the import and at every use', () => {
  test.each([
    ['SelectorHooks', 'SelectorHook', 'create', '@venizia/ardor-react'],
    ['DispatchHooks', 'DispatchHook', 'create', '@venizia/ardor-react'],
    ['ApplicationProviders', 'ApplicationProvider', 'resolve', '@venizia/ardor-admin'],
    ['Features', 'Feature', 'define', '@venizia/ardor'],
    ['StorageCodecs', 'StorageCodec', 'text', '@venizia/ardor-kernel'],
  ])('%s becomes %s', (oldName, newName, member, module) => {
    const result = run(
      [
        `import { ${oldName}, other } from '${module}';`,
        '',
        `export const a = ${oldName}.${member}();`,
        `export type TOwner = typeof ${oldName};`,
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        `import { ${newName}, other } from '${module}';`,
        '',
        `export const a = ${newName}.${member}();`,
        `export type TOwner = typeof ${newName};`,
        '',
      ].join('\n'),
    );
    expect(result.renamed).toBe(2);
    expect(result.findings).toEqual([]);
  });
});

describe('ClassRenameTransform: the IGNIS classes ARDOR re-exports', () => {
  test.each([
    ['HttpRepository', 'HTTPRepository', '@venizia/ardor/repository'],
    ['HttpDataSource', 'HTTPDataSource', '@venizia/ardor-kernel/repository'],
    ['HttpReadShapes', 'HTTPReadShapes', '@venizia/ardor/repository'],
    ['HttpExtraRequest', 'HTTPExtraRequest', '@venizia/ardor/repository'],
    ['BindingKeys', 'BindingKey', '@venizia/ardor'],
    ['ArtifactBindingKeys', 'ArtifactBindingKey', '@venizia/ardor-kernel'],
  ])('%s becomes %s from %s', (oldName, newName, module) => {
    const result = run(
      `import { ${oldName} } from '${module}';\n\nexport const a = ${oldName}.of;\nexport class B extends ${oldName} {}\n`,
    );

    expect(result.text).toBe(
      `import { ${newName} } from '${module}';\n\nexport const a = ${newName}.of;\nexport class B extends ${newName} {}\n`,
    );
    expect(result.findings).toEqual([]);
  });

  test('the baseUrl of a subclass of HttpDataSource becomes baseURL, with the class', () => {
    const result = run(
      [
        "import { HttpDataSource } from '@venizia/ardor/repository';",
        '',
        'export class Api extends HttpDataSource {',
        '  constructor() {',
        "    super({ name: 'api', baseUrl: '/api' });",
        '  }',
        '}',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { HTTPDataSource } from '@venizia/ardor/repository';",
        '',
        'export class Api extends HTTPDataSource {',
        '  constructor() {',
        "    super({ name: 'api', baseURL: '/api' });",
        '  }',
        '}',
        '',
      ].join('\n'),
    );
  });

  test('the baseUrl of a subclass of HTTPDataSource, already renamed, becomes baseURL', () => {
    const result = run(
      [
        "import { HTTPDataSource } from '@venizia/ardor/repository';",
        '',
        'export class Api extends HTTPDataSource {',
        '  constructor() {',
        "    super({ name: 'api', baseUrl: '/api' });",
        '  }',
        '}',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain("baseURL: '/api'");
    expect(result.text).not.toContain('baseUrl');
  });

  test('leaves an HttpRepository of another package alone', () => {
    const text = "import { HttpRepository } from './mine';\nexport const a = HttpRepository.of;\n";

    expect(run(text).text).toBe(text);
  });
});

describe('ClassRenameTransform: other spellings', () => {
  test('an aliased import keeps its alias and its uses', () => {
    const text =
      "import { Features as F } from '@venizia/ardor';\nexport const a = F.define({ name: 'a' });\n";

    expect(run(text).text).toBe(
      "import { Feature as F } from '@venizia/ardor';\nexport const a = F.define({ name: 'a' });\n",
    );
  });

  test('an alias equal to the new name is dropped', () => {
    const result = run(
      [
        "import { Features as Feature, type StorageCodecs as StorageCodec } from '@venizia/ardor';",
        '',
        "export const a = Feature.define({ name: 'a' });",
        'export type TCodec = typeof StorageCodec;',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { Feature, type StorageCodec } from '@venizia/ardor';",
        '',
        "export const a = Feature.define({ name: 'a' });",
        'export type TCodec = typeof StorageCodec;',
        '',
      ].join('\n'),
    );
    expect(result.findings).toEqual([]);
  });

  test('a type-only import and a shorthand property', () => {
    const result = run(
      [
        "import type { StorageCodecs } from '@venizia/ardor';",
        "import { Features } from '@venizia/ardor';",
        '',
        'export type TCodecs = typeof StorageCodecs;',
        'export const registry = { Features };',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import type { StorageCodec } from '@venizia/ardor';",
        "import { Feature } from '@venizia/ardor';",
        '',
        'export type TCodecs = typeof StorageCodec;',
        'export const registry = { Features: Feature };',
        '',
      ].join('\n'),
    );
  });

  test('a re-export by name keeps the exported name, with a note', () => {
    const result = run("import { Features } from '@venizia/ardor';\nexport { Features };\n");

    expect(result.text).toBe(
      "import { Feature } from '@venizia/ardor';\nexport { Feature as Features };\n",
    );
    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.level];
      }),
    ).toEqual([['Features', 'note']]);
  });

  test('drops the old name when the new one is already imported', () => {
    const result = run(
      "import { Feature, Features } from '@venizia/ardor';\nexport const a = [Feature.read, Features.mount];\n",
    );

    expect(result.text).toBe(
      "import { Feature } from '@venizia/ardor';\nexport const a = [Feature.read, Feature.mount];\n",
    );
  });

  test('does not touch a property, a member or a key with the same name', () => {
    const result = run(
      [
        "import { Features } from '@venizia/ardor';",
        '',
        'export const a = { Features: 1 };',
        'export const b = a.Features;',
        'export const c = Features.read;',
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('{ Features: 1 }');
    expect(result.text).toContain('a.Features;');
    expect(result.text).toContain('Feature.read;');
    expect(result.renamed).toBe(1);
  });

  test('does not touch an accessor, an enum member or a JSX attribute with the same name', () => {
    const text = [
      "import { Features } from '@venizia/ardor';",
      '',
      'export enum TFlag { Features = 1 }',
      'export class Holder {',
      '  get Features() {',
      '    return 1;',
      '  }',
      '',
      '  set Features(value: number) {}',
      '}',
      'export const a = <Panel Features={1} />;',
      'export const b = Features.read;',
      '',
    ].join('\n');
    const result = ClassRenameTransform.run({ ts, fileName: 'sample.tsx', text, hooks: false });

    expect(result.text).toBe(
      text
        .replace('import { Features }', 'import { Feature }')
        .replace('Features.read', 'Feature.read'),
    );
    expect(result.renamed).toBe(1);
  });

  test('is idempotent', () => {
    const once = run(
      "import { Features } from '@venizia/ardor';\nexport const a = Features.read;\n",
    );

    expect(run(once.text).text).toBe(once.text);
    expect(run(once.text).renamed).toBe(0);
  });
});

describe('ClassRenameTransform: what it leaves for the owner', () => {
  test('the same name from another package', () => {
    const text = "import { Features } from './mine';\nexport const a = Features.read;\n";

    expect(run(text).text).toBe(text);
  });

  test('a new name already taken by something else', () => {
    const text = [
      "import { Features } from '@venizia/ardor';",
      "import { Feature } from './mine';",
      '',
      'export const a = [Features, Feature];',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.reason).toContain('already taken');
    expect(result.findings[0]?.line).toBe(1);
  });

  test('an old name the file also declares itself', () => {
    const text =
      "import { Features } from '@venizia/ardor';\nexport const run = (Features: unknown) => Features;\n";
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.findings[0]?.name).toBe('Features');
  });
});

describe('ClassRenameTransform: a renamed static member', () => {
  test('BrowserFile.toDataUrl becomes BrowserFile.toDataURL', () => {
    const result = run(
      [
        "import { BrowserFile } from '@venizia/ardor-kernel';",
        '',
        'export const a = BrowserFile.toDataUrl({ blob });',
        'export const b = BrowserFile.save;',
        'export const c = other.toDataUrl;',
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { BrowserFile } from '@venizia/ardor-kernel';",
        '',
        'export const a = BrowserFile.toDataURL({ blob });',
        'export const b = BrowserFile.save;',
        'export const c = other.toDataUrl;',
        '',
      ].join('\n'),
    );
    expect(result.renamed).toBe(1);
  });

  test('follows an alias of the class, and leaves another package', () => {
    const aliased = run(
      "import { BrowserFile as Files } from '@venizia/ardor';\nexport const a = Files.toDataUrl;\n",
    );
    const other =
      "import { BrowserFile } from './mine';\nexport const a = BrowserFile.toDataUrl;\n";

    expect(aliased.text).toContain('Files.toDataURL;');
    expect(run(other).text).toBe(other);
  });
});

describe('ClassRenameTransform: a renamed constructor option and field', () => {
  test('the options of new DefaultNetworkRequestService', () => {
    const result = run(
      [
        "import { DefaultNetworkRequestService } from '@venizia/ardor';",
        '',
        "export const a = new DefaultNetworkRequestService({ name: 'a', baseUrl: '/api' });",
        "export const b = new DefaultNetworkRequestService({ name: 'b', baseUrl });",
        '',
      ].join('\n'),
    );

    expect(result.text).toBe(
      [
        "import { DefaultNetworkRequestService } from '@venizia/ardor';",
        '',
        "export const a = new DefaultNetworkRequestService({ name: 'a', baseURL: '/api' });",
        "export const b = new DefaultNetworkRequestService({ name: 'b', baseURL: baseUrl });",
        '',
      ].join('\n'),
    );
    expect(result.renamed).toBe(2);
    expect(result.findings).toEqual([]);
  });

  test('super, this and new in a subclass declared in the file with no constructor', () => {
    const result = run(
      [
        "import { DefaultNetworkRequestService } from '@venizia/ardor';",
        '',
        'class Api extends DefaultNetworkRequestService {',
        '  read() {',
        '    return this.baseUrl;',
        '  }',
        '}',
        '',
        'class AdminApi extends Api {}',
        '',
        "export const api = new Api({ name: 'x', baseUrl: '/x' });",
        "export const admin = new AdminApi({ name: 'y', baseUrl: '/y' });",
        '',
      ].join('\n'),
    );

    expect(result.text).toContain('return this.baseURL;');
    expect(result.text).toContain("new Api({ name: 'x', baseURL: '/x' });");
    expect(result.text).toContain("new AdminApi({ name: 'y', baseURL: '/y' });");
    expect(result.findings).toEqual([]);
  });

  test('new on a subclass with its own constructor is listed, its super and this are renamed', () => {
    const result = run(
      [
        "import { DefaultNetworkRequestService } from '@venizia/ardor';",
        '',
        'class Api extends DefaultNetworkRequestService {',
        '  constructor() {',
        "    super({ name: 'api', baseUrl: '/api' });",
        '  }',
        '',
        '  read() {',
        '    return this.baseUrl;',
        '  }',
        '}',
        '',
        "export const api = new Api({ name: 'x', baseUrl: '/x' });",
        '',
      ].join('\n'),
    );

    expect(result.text).toContain("super({ name: 'api', baseURL: '/api' });");
    expect(result.text).toContain('return this.baseURL;');
    expect(result.text).toContain("new Api({ name: 'x', baseUrl: '/x' });");
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.name).toBe('new Api');
    expect(result.findings[0]?.line).toBe(13);
  });

  test('a subclass of a subclass with a constructor is not rewritten at new', () => {
    const result = run(
      [
        "import { DefaultNetworkRequestService } from '@venizia/ardor';",
        '',
        'class Api extends DefaultNetworkRequestService {',
        '  constructor(opts: { path: string }) {',
        "    super({ name: 'api', baseUrl: opts.path });",
        '  }',
        '}',
        '',
        'class AdminApi extends Api {}',
        '',
        "export const admin = new AdminApi({ baseUrl: '/y' });",
        '',
      ].join('\n'),
    );

    expect(result.text).toContain("super({ name: 'api', baseURL: opts.path });");
    expect(result.text).toContain("new AdminApi({ baseUrl: '/y' });");
    expect(
      result.findings.map((finding) => {
        return finding.name;
      }),
    ).toEqual(['new AdminApi']);
  });

  test('a subclass that declares its own baseUrl is skipped and listed', () => {
    const text = [
      "import { DefaultNetworkRequestService } from '@venizia/ardor';",
      '',
      'class Api extends DefaultNetworkRequestService {',
      "  protected baseUrl = '/api';",
      '',
      '  constructor() {',
      "    super({ name: 'api', baseUrl: '/api' });",
      '  }',
      '',
      '  read() {',
      '    return this.baseUrl;',
      '  }',
      '}',
      '',
      'class Other extends DefaultNetworkRequestService {',
      '  constructor(protected baseUrl: string) {',
      "    super({ name: 'other' });",
      '  }',
      '}',
      '',
      "export const api = new Api({ name: 'x', baseUrl: '/x' });",
      'export const other = Other;',
      '',
    ].join('\n');
    const result = run(text);

    expect(result.text).toBe(text);
    expect(result.renamed).toBe(0);

    const classFindings = result.findings.filter((finding) => {
      return finding.name === 'Api' || finding.name === 'Other';
    });

    expect(
      classFindings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['Api', 3],
      ['Other', 15],
    ]);
  });

  test('lists every baseUrl it did not rewrite, in a file that imports the service', () => {
    const result = run(
      [
        "import type { DefaultNetworkRequestService } from '@venizia/ardor-kernel';",
        '',
        "const options = { name: 'a', baseUrl: '/a' };",
        'export const send = (service: DefaultNetworkRequestService) => {',
        "  return service.doRequest({ baseUrl: '/b', paths: ['x'] });",
        '};',
        'export const read = (opts: { baseUrl: string }) => opts.baseUrl;',
        '',
      ].join('\n'),
    );

    expect(result.renamed).toBe(0);
    expect(
      result.findings.map((finding) => {
        return [finding.name, finding.line, finding.level];
      }),
    ).toEqual([
      ['.baseUrl', 3, undefined],
      ['.baseUrl', 5, undefined],
      ['.baseUrl', 7, undefined],
      ['.baseUrl', 7, undefined],
    ]);
  });

  test('lists no baseUrl in a file that does not import the service from ARDOR', () => {
    const mine =
      "import { DefaultNetworkRequestService } from './mine';\nimport { Features } from '@venizia/ardor';\nexport const a = { baseUrl: '/a', f: Features };\n";

    expect(run(mine).findings).toEqual([]);
  });

  test('leaves the baseUrl of an IGNIS data source and another package', () => {
    const ignis = [
      "import { DefaultNetworkRequestService } from '@venizia/ardor';",
      "import { HttpDataSource } from '@venizia/ignis-connectors/http';",
      '',
      'class Source extends HttpDataSource {',
      '  constructor() {',
      "    super({ baseUrl: '/api' });",
      '  }',
      '}',
      '',
      "export const s = new HttpDataSource({ baseUrl: '/api' });",
      'export const keep = [Source, DefaultNetworkRequestService];',
      '',
    ].join('\n');
    const other =
      "import { DefaultNetworkRequestService } from './mine';\nexport const a = new DefaultNetworkRequestService({ baseUrl: '/api' });\n";

    expect(run(ignis).text).toBe(ignis);
    expect(
      run(ignis).findings.map((finding) => {
        return [finding.name, finding.line];
      }),
    ).toEqual([
      ['.baseUrl', 6],
      ['.baseUrl', 10],
    ]);
    expect(run(other).text).toBe(other);
    expect(run(other).findings).toEqual([]);
  });
});

describe('ardor codemod namespace: the renamed classes', () => {
  test('a moved function and its renamed class meet in one import', () => {
    const result = Migration.run({
      ts,
      fileName: 'sample.ts',
      hooks: false,
      text: [
        "import { Features, loadFeatureMessages } from '@venizia/ardor-admin';",
        '',
        'export const x = [loadFeatureMessages, Features.read];',
        '',
      ].join('\n'),
    });

    expect(result.text).toBe(
      [
        "import { Feature } from '@venizia/ardor-admin';",
        '',
        'export const x = [Feature.loadMessages, Feature.read];',
        '',
      ].join('\n'),
    );
    expect(result.findings).toEqual([]);
  });

  test('FileUtility.toDataUrl goes straight to BrowserFile.toDataURL', () => {
    const result = Migration.run({
      ts,
      fileName: 'sample.ts',
      hooks: false,
      text: "import { FileUtility } from '@venizia/ardor';\nexport const a = FileUtility.toDataUrl({ blob });\n",
    });

    expect(result.text).toBe(
      "import { BrowserFile } from '@venizia/ardor';\nexport const a = BrowserFile.toDataURL({ blob });\n",
    );
  });
});
