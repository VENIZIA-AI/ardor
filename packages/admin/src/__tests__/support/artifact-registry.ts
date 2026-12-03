import { afterEach, beforeEach } from 'bun:test';
import type { IArtifactMetadata } from '@venizia/ignis-kernel/metadata';
import { MetadataRegistry } from '@venizia/ignis-kernel/metadata';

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
