import { describe, expect, test } from 'bun:test';
import * as ts from 'typescript';

import { BuildInfoOptionsTransform } from '#src/codemod/build-info-options/transform';

const run = (text: string) => {
  return BuildInfoOptionsTransform.run({ ts, fileName: 'vite.config.ts', text, hooks: false });
};

const IMPORT = "import { buildInfoFile } from '@venizia/ardor/vite';\n";

describe('BuildInfoOptionsTransform', () => {
  test('deletes onUnresolved and frameworkScope and keeps the other options', () => {
    const result = run(
      `${IMPORT}export default { plugins: [buildInfoFile({ fileName: 'a.json', onUnresolved: 'unspecified', frameworkScope: '@acme/', root: '.' })] };\n`,
    );

    expect(result.text).toBe(
      `${IMPORT}export default { plugins: [buildInfoFile({ fileName: 'a.json', root: '.' })] };\n`,
    );
    expect(result.renamed).toBe(2);
    expect(result.findings).toEqual([]);
  });

  test('deletes the last property with its trailing comma, on its own line', () => {
    const result = run(
      `${IMPORT}buildInfoFile({\n  fileName: 'a.json',\n  onUnresolved: 'error',\n});\n`,
    );

    expect(result.text).toBe(`${IMPORT}buildInfoFile({\n  fileName: 'a.json',\n});\n`);
    expect(result.renamed).toBe(1);
  });

  test('deletes a shorthand property', () => {
    const result = run(
      `${IMPORT}const onUnresolved = 'error';\nbuildInfoFile({ onUnresolved, root: '.' });\n`,
    );

    expect(result.text).toBe(
      `${IMPORT}const onUnresolved = 'error';\nbuildInfoFile({ root: '.' });\n`,
    );
  });

  test('follows an import under another name', () => {
    const result = run(
      "import { buildInfoFile as stamp } from '@venizia/ardor/vite';\nstamp({ onUnresolved: 'error' });\n",
    );

    expect(result.text).toBe(
      "import { buildInfoFile as stamp } from '@venizia/ardor/vite';\nstamp({ });\n",
    );
  });

  test('lists options that are not a literal, with their line, and changes nothing', () => {
    const before = `${IMPORT}const options = { onUnresolved: 'error' };\nbuildInfoFile(options);\n`;
    const result = run(before);

    expect(result.text).toBe(before);
    expect(result.renamed).toBe(0);
    expect(
      result.findings.map((finding) => {
        return finding.line;
      }),
    ).toEqual([3]);
  });

  test('leaves a call of another function of the same name and a file with no import', () => {
    const other =
      "import { buildInfoFile } from './local';\nbuildInfoFile({ onUnresolved: 'error' });\n";

    expect(run(other).text).toBe(other);
    expect(run("buildInfoFile({ onUnresolved: 'error' });\n").renamed).toBe(0);
  });
});
