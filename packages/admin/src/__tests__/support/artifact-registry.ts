import { afterEach, beforeEach } from 'bun:test';
import type { IArtifactIndex } from '@venizia/ignis-kernel';
import type { IArtifactMetadata } from '@venizia/ignis-kernel/metadata';
import { ArtifactTypes, MetadataRegistry } from '@venizia/ignis-kernel/metadata';

/**
 * Puts the process-wide artifact list back after each test of the suite it is called in: a class a
 * test decorates joins the list, and the suites that run after must not see it. The options of each
 * class are read back from the class, so the list returns as it was, in its order.
 */
export const restoreArtifactsAfterEach = (): void => {
  const { artifacts } = MetadataRegistry.getInstance();
  let saved: Array<{ target: object; metadata: IArtifactMetadata }> = [];

  beforeEach(() => {
    saved = artifacts.list().map((target) => {
      const metadata = artifacts.get({ target });

      if (!metadata) {
        throw new Error(
          `[restoreArtifactsAfterEach] ${typeof target === 'function' ? target.name : 'An object'} is listed with no options: give it a type`,
        );
      }

      return { target, metadata };
    });
  });

  afterEach(() => {
    artifacts.reset();

    for (const { target, metadata } of saved) {
      artifacts.register({ target, metadata });
    }
  });
};

/**
 * Every class a stereotype decorated, as an index: the stand-in the tests use for what an
 * application lists in `artifacts()`, so a suite can decorate classes in its own file and register
 * them all. An application never discovers by itself.
 */
export const discoveredIndex = (): IArtifactIndex => {
  const { artifacts } = MetadataRegistry.getInstance();
  const fields = {
    [ArtifactTypes.CONFIGURATION]: 'configurations',
    [ArtifactTypes.DATASOURCE]: 'dataSources',
    [ArtifactTypes.COMPONENT]: 'components',
    [ArtifactTypes.REPOSITORY]: 'repositories',
    [ArtifactTypes.SERVICE]: 'services',
    [ArtifactTypes.CONTROLLER]: 'controllers',
  } as const;
  const index: IArtifactIndex = {};
  const custom: Record<string, Array<object>> = {};

  const decorated = artifacts.list();

  for (const target of decorated) {
    const type = artifacts.get({ target })?.type;
    const field = type ? Reflect.get(fields, type) : undefined;

    if (field) {
      Reflect.set(index, field, [...(Reflect.get(index, field) ?? []), target]);
    } else if (type && ArtifactTypes.definitionOf({ type })) {
      custom[type] = [...(custom[type] ?? []), target];
    }
  }

  if (Object.keys(custom).length > 0) {
    Reflect.set(index, 'custom', custom);
  }

  return index;
};
