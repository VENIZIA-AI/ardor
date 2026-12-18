import { describe, expect, test } from 'bun:test';

import { findLayoutViolations, MIGRATED } from '../package-layout';

const ALL = ['kernel', 'react', 'admin', 'ardor'];

const GOOD_TREE = [
  'packages/kernel/src/index.ts',
  'packages/kernel/src/auth/service.ts',
  'packages/kernel/src/auth/token.store.ts',
  'packages/kernel/src/network/response-reader.ts',
  'packages/kernel/src/common/types.ts',
  'packages/kernel/src/__tests__/auth/service.test.ts',
  'packages/kernel/src/__tests__/helpers/fake-storage.ts',
  'packages/react/src/viewport/use-media-query.ts',
  'packages/admin/src/i18n/locales/en.ts',
  'packages/ardor/src/namespace/index.ts',
  'packages/ardor/src/foreign/host/index.ts',
  'packages/ardor/src/foreign/ipc/channel/channel.ts',
  'packages/ardor/src/codemod/cli/index.ts',
  'README.md',
  'packages/kernel/package.json',
];

describe('package-layout', () => {
  test('a good tree has no violation', () => {
    expect(findLayoutViolations({ files: GOOD_TREE, migrated: ALL })).toEqual([]);
  });

  test('L1: a top-level folder outside the list is reported once', () => {
    const found = findLayoutViolations({
      files: ['packages/kernel/src/decorators/a.ts', 'packages/kernel/src/decorators/b.ts'],
      migrated: ['kernel'],
    });

    expect(found).toEqual([
      'L1 packages/kernel/src/decorators/ - not in the kernel top-level list',
    ]);
  });

  test('L2: a catch-all folder deep under src is reported', () => {
    const found = findLayoutViolations({
      files: ['packages/kernel/src/auth/helpers/recovery.helper.ts'],
      migrated: ['kernel'],
    });

    expect(found).toEqual(['L2 packages/kernel/src/auth/helpers/ - catch-all folder']);
  });

  test('L2: a catch-all folder under __tests__ is allowed', () => {
    const found = findLayoutViolations({
      files: ['packages/kernel/src/__tests__/utilities/fake.ts'],
      migrated: ['kernel'],
    });

    expect(found).toEqual([]);
  });

  test('L3: a file that repeats its folder name is reported, tests included', () => {
    const found = findLayoutViolations({
      files: [
        'packages/ardor/src/foreign/foreign-scope.ts',
        'packages/kernel/src/__tests__/network/network-request.test.ts',
      ],
      migrated: ['ardor', 'kernel'],
    });

    expect(found).toEqual([
      "L3 packages/ardor/src/foreign/foreign-scope.ts - repeats its folder name 'foreign'",
      "L3 packages/kernel/src/__tests__/network/network-request.test.ts - repeats its folder name 'network'",
    ]);
  });

  test('L4: a folder named like its package is reported', () => {
    const found = findLayoutViolations({
      files: ['packages/ardor/src/namespace/ardor/index.ts'],
      migrated: ['ardor'],
    });

    expect(found).toEqual(['L4 packages/ardor/src/namespace/ardor/ - named like its package']);
  });

  test('an empty migrated list checks nothing', () => {
    const broken = [
      'packages/kernel/src/utilities/x.ts',
      'packages/ardor/src/ardor/index.ts',
      'packages/ardor/src/ipc/ipc-channel.ts',
    ];

    expect(findLayoutViolations({ files: broken, migrated: [] })).toEqual([]);
    expect(findLayoutViolations({ files: broken, migrated: ALL })).not.toEqual([]);
  });

  test('MIGRATED is the default list, and only the migrated packages are checked', () => {
    const broken = ['kernel', 'react', 'admin', 'ardor'].map((pkg) => {
      return `packages/${pkg}/src/utilities/x.ts`;
    });

    expect(MIGRATED).toEqual(['kernel', 'react', 'admin', 'ardor']);
    expect(findLayoutViolations({ files: broken })).toEqual([
      'L1 packages/kernel/src/utilities/ - not in the kernel top-level list',
      'L2 packages/kernel/src/utilities/ - catch-all folder',
      'L1 packages/react/src/utilities/ - not in the react top-level list',
      'L2 packages/react/src/utilities/ - catch-all folder',
      'L1 packages/admin/src/utilities/ - not in the admin top-level list',
      'L2 packages/admin/src/utilities/ - catch-all folder',
      'L1 packages/ardor/src/utilities/ - not in the ardor top-level list',
      'L2 packages/ardor/src/utilities/ - catch-all folder',
    ]);
  });
});
