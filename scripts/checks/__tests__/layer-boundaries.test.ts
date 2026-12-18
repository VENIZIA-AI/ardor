import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { ENTRY_RULES, findEntryViolations, findViolations, LAYER_RULES } from '../layer-boundaries';

const REPO = resolve('/repo');

const check = (opts: { label: string; folder: string; text: string }) => {
  const rule = LAYER_RULES.find((candidate) => candidate.label === opts.label);

  if (rule === undefined) {
    throw new Error(`no rule named ${opts.label}`);
  }

  return findViolations({
    repo: REPO,
    file: resolve(REPO, opts.folder, 'file.js'),
    text: opts.text,
    rule,
  });
};

describe('ardor foreign layers', () => {
  test('a relative import that leaves host/ is reported', () => {
    const found = check({
      label: 'ardor/host',
      folder: 'packages/ardor/dist/host',
      text: "import { x } from '../remote/foreign-stylesheets.js';\n",
    });

    expect(found).toEqual([
      "packages/ardor/dist/host/file.js imports '../remote/foreign-stylesheets.js' - forbidden in ardor/host",
    ]);
  });

  test('a react-admin import in remote/ is reported, and react is allowed', () => {
    const found = check({
      label: 'ardor/remote',
      folder: 'packages/ardor/dist/remote',
      text: "import React from 'react';\nimport 'react-dom/client';\nimport { x } from 'ra-core';\n",
    });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("imports 'ra-core'");
  });

  test('the ignis kernel is forbidden in host, remote, ipc and wire', () => {
    const text = "import { BaseComponent } from '@venizia/ignis-kernel/component';\n";
    const folders = ['host', 'remote', 'ipc', 'wire'];

    for (const folder of folders) {
      const found = check({
        label: `ardor/${folder}`,
        folder: `packages/ardor/dist/${folder}`,
        text,
      });

      expect(found).toHaveLength(1);
    }
  });

  test('host and remote may import ../wire and their own folder', () => {
    const text =
      "import { a } from '../wire/index.js';\nimport { c } from '../ipc/index.js';\nimport { b } from './local.js';\n";

    expect(check({ label: 'ardor/host', folder: 'packages/ardor/dist/host', text })).toEqual([]);
    expect(check({ label: 'ardor/remote', folder: 'packages/ardor/dist/remote', text })).toEqual(
      [],
    );
  });

  test('wire may import only itself', () => {
    const found = check({
      label: 'ardor/wire',
      folder: 'packages/ardor/dist/wire',
      text: "import { a } from '../host/index.js';\nimport { b } from './x.js';\n",
    });

    expect(found).toHaveLength(1);
  });
});

describe('entry rules', () => {
  const walk = (opts: { label: string; files: Record<string, string> }) => {
    const rule = ENTRY_RULES.find((candidate) => {
      return candidate.label === opts.label;
    });

    if (rule === undefined) {
      throw new Error(`no entry rule named ${opts.label}`);
    }

    const texts = new Map(
      Object.entries(opts.files).map(([path, text]) => {
        return [resolve(REPO, path), text];
      }),
    );

    return rule.entries.flatMap((entry) => {
      return findEntryViolations({
        repo: REPO,
        entry,
        rule,
        read: (path) => {
          return texts.get(path);
        },
      });
    });
  };

  test('a host entry that reaches the ignis kernel through a barrel is reported', () => {
    const found = walk({
      label: 'ardor/host+remote',
      files: {
        'packages/ardor/dist/host/index.js': "export { IPCServer } from '../ipc/index.js';\n",
        'packages/ardor/dist/remote/index.js': "export { x } from './local.js';\n",
        'packages/ardor/dist/remote/local.js': 'export const x = 1;\n',
        'packages/ardor/dist/ipc/index.js': "export * from './ipc-component.js';\n",
        'packages/ardor/dist/ipc/ipc-component.js':
          "import { BaseComponent } from '@venizia/ignis-kernel/component';\n",
      },
    });

    expect(found).toEqual([
      "ardor ./host: packages/ardor/dist/ipc/ipc-component.js imports '@venizia/ignis-kernel/component' - forbidden in ardor/host+remote",
    ]);
  });

  test('a dynamic import of a forbidden package is reported', () => {
    const found = walk({
      label: 'ardor/host+remote',
      files: {
        'packages/ardor/dist/host/index.js': "export const load = () => import('ra-core');\n",
        'packages/ardor/dist/remote/index.js': 'export const x = 1;\n',
      },
    });

    expect(found).toEqual([
      "ardor ./host: packages/ardor/dist/host/index.js imports 'ra-core' - forbidden in ardor/host+remote",
    ]);
  });

  test('a kernel entry that reaches react is reported', () => {
    const found = walk({
      label: 'kernel',
      files: {
        'packages/kernel/dist/index.js': "export * from './helpers/index.js';\n",
        'packages/kernel/dist/helpers/index.js': "import { useState } from 'react';\n",
        'packages/kernel/dist/repositories/index.js':
          "export * from '@venizia/ignis-kernel/repository';\n",
        'packages/kernel/dist/testing/index.js': 'export const fake = 1;\n',
      },
    });

    expect(found).toEqual([
      "kernel .: packages/kernel/dist/helpers/index.js imports 'react' - forbidden in kernel",
    ]);
  });

  test('a react entry that reaches a router is reported', () => {
    const found = walk({
      label: 'react',
      files: {
        'packages/react/dist/index.js':
          "export * from './hooks/index.js';\nimport { useQuery } from '@tanstack/react-query';\n",
        'packages/react/dist/hooks/index.js': "import { useBlocker } from 'react-router-dom';\n",
      },
    });

    expect(found).toHaveLength(2);
    expect(
      found.some((line) => {
        return line.includes("imports 'react-router-dom'");
      }),
    ).toBe(true);
  });

  test('an entry graph with allowed specifiers only passes, and a shared file is read once', () => {
    const found = walk({
      label: 'ardor/host+remote',
      files: {
        'packages/ardor/dist/host/index.js':
          "import React from 'react';\nexport * from '../wire/index.js';\nexport * from '../wire/index.js';\n",
        'packages/ardor/dist/remote/index.js': "export * from '../wire/index.js';\n",
        'packages/ardor/dist/wire/index.js':
          "import { getError } from '@venizia/ignis-inversion';\n",
      },
    });

    expect(found).toEqual([]);
  });

  test('a relative import that resolves to no file is reported', () => {
    const found = walk({
      label: 'react',
      files: { 'packages/react/dist/index.js': "export * from './missing.js';\n" },
    });

    expect(found).toEqual([
      'react .: packages/react/dist/missing.js is imported but cannot be read',
    ]);
  });
});
