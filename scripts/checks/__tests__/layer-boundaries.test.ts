import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { findViolations, LAYER_RULES } from '../layer-boundaries';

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

describe('the UI stack and the ignis boot layers', () => {
  test('kernel and react may not import the router or the query client', () => {
    for (const label of ['kernel', 'react']) {
      const found = check({
        label,
        folder: `packages/${label}/dist`,
        text: "import { useQuery } from '@tanstack/react-query';\nimport 'react-router-dom';\n",
      });

      expect(found).toHaveLength(2);
    }
  });

  test('react may not import the admin package, the foreign layers may not import ignis boot', () => {
    expect(
      check({
        label: 'react',
        folder: 'packages/react/dist',
        text: "import 'ardor-admin';\nimport '@venizia/ardor-admin';\n",
      }),
    ).toHaveLength(1);
    expect(
      check({
        label: 'ardor/host',
        folder: 'packages/ardor/dist/foreign/host',
        text: "import '@venizia/ignis-boot';\nimport '@venizia/ignis-connectors/x';\n",
      }),
    ).toHaveLength(2);
  });
});

describe('ardor foreign layers', () => {
  test('a relative import that leaves host/ is reported', () => {
    const found = check({
      label: 'ardor/host',
      folder: 'packages/ardor/dist/foreign/host',
      text: "import { x } from '../remote/stylesheet/stylesheet.js';\n",
    });

    expect(found).toEqual([
      "packages/ardor/dist/foreign/host/file.js imports '../remote/stylesheet/stylesheet.js' - forbidden in ardor/host",
    ]);
  });

  test('a react-admin import in remote/react is reported, and react is allowed', () => {
    const found = check({
      label: 'ardor/remote/react',
      folder: 'packages/ardor/dist/foreign/remote/react',
      text: "import React from 'react';\nimport 'react-dom/client';\nimport { x } from 'ra-core';\n",
    });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain("imports 'ra-core'");
  });

  test('React is forbidden in remote, federation, frame, wire and ipc, and allowed in host', () => {
    const text = "import React from 'react';\nimport 'react-dom/client';\n";
    const folders = ['remote', 'federation', 'frame', 'wire', 'ipc'];

    for (const folder of folders) {
      const found = check({
        label: `ardor/${folder}`,
        folder: `packages/ardor/dist/foreign/${folder}`,
        text,
      });

      expect(found).toHaveLength(2);
    }

    expect(
      check({ label: 'ardor/host', folder: 'packages/ardor/dist/foreign/host', text }),
    ).toEqual([]);
  });

  test('the remote rule leaves remote/react to its own rule', () => {
    const remote = LAYER_RULES.find((rule) => rule.label === 'ardor/remote');

    expect(remote?.skip).toEqual(['packages/ardor/dist/foreign/remote/react']);
    expect(LAYER_RULES.some((rule) => rule.label === 'ardor/remote/react')).toBe(true);
  });

  test('the ignis kernel is forbidden in host, remote, ipc and wire', () => {
    const text = "import { BaseComponent } from '@venizia/ignis-kernel/component';\n";
    const folders = ['host', 'remote', 'ipc', 'wire'];

    for (const folder of folders) {
      const found = check({
        label: `ardor/${folder}`,
        folder: `packages/ardor/dist/foreign/${folder}`,
        text,
      });

      expect(found).toHaveLength(1);
    }
  });

  test('host and remote may import ../wire and their own folder', () => {
    const text =
      "import { a } from '../wire/index.js';\nimport { c } from '../ipc/index.js';\nimport { b } from './local.js';\n";

    expect(
      check({ label: 'ardor/host', folder: 'packages/ardor/dist/foreign/host', text }),
    ).toEqual([]);
    expect(
      check({ label: 'ardor/remote', folder: 'packages/ardor/dist/foreign/remote', text }),
    ).toEqual([]);
  });

  test('a #src import is resolved inside dist: a higher layer is still caught', () => {
    const text =
      "import { a } from '#src/admin/x';\nimport { b } from '#src/foreign/wire/y';\nimport { c } from '#src/foreign/host/z';\n";

    expect(
      check({ label: 'ardor/wire', folder: 'packages/ardor/dist/foreign/wire', text }),
    ).toHaveLength(2);
    expect(
      check({ label: 'ardor/host', folder: 'packages/ardor/dist/foreign/host', text }),
    ).toHaveLength(1);
  });

  test('wire may import only itself', () => {
    const found = check({
      label: 'ardor/wire',
      folder: 'packages/ardor/dist/foreign/wire',
      text: "import { a } from '../host/index.js';\nimport { b } from './x.js';\n",
    });

    expect(found).toHaveLength(1);
  });
});
