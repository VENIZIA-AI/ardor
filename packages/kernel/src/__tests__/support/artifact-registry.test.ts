import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';
import type { IArtifactMetadata } from '@venizia/ignis-kernel/metadata';
import { MetadataRegistry, service } from '@venizia/ignis-kernel/metadata';
import { restoreArtifactsAfterEach } from '#src/__tests__/support/artifact-registry';

describe('restoreArtifactsAfterEach', () => {
  const { artifacts } = MetadataRegistry.getInstance();
  let before: ReadonlyArray<object> = [];
  let optionsBefore: Array<IArtifactMetadata | undefined> = [];
  let added: object | undefined;

  restoreArtifactsAfterEach();

  test('a class decorated in a test joins the list', () => {
    before = artifacts.list();
    optionsBefore = before.map((target) => {
      return artifacts.get({ target });
    });

    @service()
    class Added {}

    added = Added;

    expect(artifacts.list()).toContain(Added);
  });

  test('the next test sees the same list in the same order, with the same options', () => {
    expect(added).toBeDefined();
    expect(artifacts.list()).toEqual(before);
    expect(artifacts.list()).not.toContain(added);
    expect(
      artifacts.list().map((target) => {
        return artifacts.get({ target });
      }),
    ).toEqual(optionsBefore);
  });
});
