import { ArtifactGroup, ArtifactTypes } from '@venizia/ignis-kernel/metadata';
import { BindingKeys, BindingScopes } from '@venizia/ignis-inversion';
import 'reflect-metadata';

import { afterEach, describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import { component, configuration, service } from '#src/artifact/metadata';
import type { IApplicationInfo, IArdorArtifactIndex } from '#src/common/index';
import { RejectionUtility } from '@venizia/dev-configs/testing';

@service()
class IndexedService {}

@component()
class IndexedComponent {}

@configuration()
class IndexedConfiguration {}

const transientEmitter = ArtifactTypes.define({
  type: 'artifact-index-emitter',
  namespace: 'artifact-index-emitters',
  scope: BindingScopes.TRANSIENT,
});

@transientEmitter()
class IndexedEmitter {}

@transientEmitter({ scope: BindingScopes.SINGLETON })
class SingletonEmitter {}

// Never decorated: an index that lists it names a class discovery never saw.
class ForgottenService {}
class ForgottenEmitter {}
class ForgottenConfiguration {}

// The exact shape `ignis-artifacts generate` emits, empty kinds included.
const generated: IArdorArtifactIndex = {
  configurations: [IndexedConfiguration],
  dataSources: [],
  components: [IndexedComponent],
  repositories: [],
  services: [IndexedService],
  controllers: [],
};

const createApplication = (opts: { artifacts: Array<IArdorArtifactIndex> }) => {
  class IndexedApplication extends TestArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'artifact-index', version: '1.0.0', description: 'generated artifact index' };
    }

    override artifacts(): Array<IArdorArtifactIndex> {
      return opts.artifacts;
    }

    bindContext(): void {}
  }

  return new IndexedApplication();
};

// What IGNIS's `ArtifactGroup` looks like to a reader: a brand, the folder and module it came from,
// and a flat index as `content` when a bundler plugin inlined it. Its kind fields are getters that
// throw, so a check that reads `group.services` fails the boot.
class FakeArtifactGroup {
  readonly isArtifactGroup = true as const;
  readonly folder: string | undefined = undefined;
  readonly site: string | undefined = undefined;

  constructor(readonly content: IArdorArtifactIndex | undefined) {}

  get services(): never {
    throw new Error('a group has no services until it is resolved');
  }
}

describe('AbstractArdorApplication.artifacts', () => {
  test('starts with a generated index whose every class was discovered, and binds them', async () => {
    const application = createApplication({ artifacts: [generated] });
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.IndexedService' }) }),
    ).toBeInstanceOf(IndexedService);
    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'components.IndexedComponent' }) }),
    ).toBeInstanceOf(IndexedComponent);
  });

  test('throws when an index lists a class that was never discovered', async () => {
    const application = createApplication({
      artifacts: [{ ...generated, services: [IndexedService, ForgottenService] }],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[artifacts\] 'services' lists ForgottenService, which was never discovered/,
      ),
    });
  });

  test('binds a class of a defined type with the scope of its definition', async () => {
    const application = createApplication({
      artifacts: [{ ...generated, custom: { 'artifact-index-emitter': [IndexedEmitter] } }],
    });
    await application.start();

    const key = BindingKeys.build<object>({ key: 'artifact-index-emitters.IndexedEmitter' });
    expect(application.get<object>({ key })).toBeInstanceOf(IndexedEmitter);
    expect(application.get<object>({ key })).not.toBe(application.get<object>({ key }));
  });

  test('a class that sets its own scope keeps it over the scope of its type', async () => {
    const application = createApplication({
      artifacts: [{ ...generated, custom: { 'artifact-index-emitter': [SingletonEmitter] } }],
    });
    await application.start();

    const key = BindingKeys.build<object>({ key: 'artifact-index-emitters.SingletonEmitter' });
    expect(application.get<object>({ key })).toBe(application.get<object>({ key }));
  });

  test('throws when an index lists a class of a defined type that was never discovered', async () => {
    const application = createApplication({
      artifacts: [{ ...generated, custom: { 'artifact-index-emitter': [ForgottenEmitter] } }],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[artifacts\] 'custom.artifact-index-emitter' lists ForgottenEmitter, which was never discovered/,
      ),
    });
  });

  /**
   * The positive control for the check above: it reads every kind of every index, not only the
   * first index or the `services` field.
   */
  test('checks every kind of every index', async () => {
    const application = createApplication({
      artifacts: [generated, { configurations: [ForgottenConfiguration] }],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[artifacts\] 'configurations' lists ForgottenConfiguration, which was never discovered/,
      ),
    });
  });

  describe('with an IGNIS artifact group', () => {
    test('starts, checking the inlined content', async () => {
      const application = createApplication({
        artifacts: [new FakeArtifactGroup({ services: [IndexedService] }) as IArdorArtifactIndex],
      });
      await application.start();

      expect(
        application.get({ key: BindingKeys.build<unknown>({ key: 'services.IndexedService' }) }),
      ).toBeInstanceOf(IndexedService);
    });

    // `ArtifactGroup.define()` and `application()` build this shape: no content, no own resolve. It
    // resolves through the resolver `@venizia/ignis-boot/auto` installs.
    describe('and no resolve of its own', () => {
      afterEach(() => {
        ArtifactGroup.setResolver({ resolve: undefined });
      });

      test('resolves through the resolver installed in the realm', async () => {
        ArtifactGroup.setResolver({
          resolve: async () => {
            @service()
            class RealmService {}

            return { services: [RealmService] };
          },
        });
        const application = createApplication({
          artifacts: [new FakeArtifactGroup(undefined) as IArdorArtifactIndex],
        });
        await application.start();

        expect(
          application.get<object>({
            key: BindingKeys.build<object>({ key: 'services.RealmService' }),
          }).constructor.name,
        ).toBe('RealmService');
      });

      test('throws the IGNIS error naming @venizia/ignis-boot/auto when no resolver is installed', async () => {
        const application = createApplication({
          artifacts: [new FakeArtifactGroup(undefined) as IArdorArtifactIndex],
        });

        const result = await RejectionUtility.rejectionOf({ task: application.start() });
        expect(result).toMatchObject({
          message: expect.stringMatching(
            /\[ArtifactGroup\] '<application>' has no content.*Import @venizia\/ignis-boot\/auto/,
          ),
        });
      });
    });

    test('throws when the inlined content lists a class that was never discovered', async () => {
      const application = createApplication({
        artifacts: [new FakeArtifactGroup({ services: [ForgottenService] }) as IArdorArtifactIndex],
      });

      const result = await RejectionUtility.rejectionOf({ task: application.start() });
      expect(result).toMatchObject({
        message: expect.stringMatching(
          /\[artifacts\] 'services' lists ForgottenService, which was never discovered/,
        ),
      });
    });
  });

  describe('with a group that has no content', () => {
    // Resolving a real group imports the application's modules, which decorates them; the fake one
    // decorates inside `resolve()` so the class is discoverable only after start() called it.
    class ResolvingGroup {
      readonly isArtifactGroup = true as const;
      readonly folder: string | undefined = undefined;
      readonly site: string | undefined = undefined;
      readonly content: IArdorArtifactIndex | undefined = undefined;
      resolveCalls = 0;

      constructor(private readonly resolver: () => Promise<IArdorArtifactIndex>) {}

      async resolve(): Promise<IArdorArtifactIndex> {
        this.resolveCalls++;

        return this.resolver();
      }

      get services(): never {
        throw new Error('a group has no services until it is resolved');
      }
    }

    test('resolves it before registering, so a class nothing imported is bound', async () => {
      const group = new ResolvingGroup(async () => {
        @service()
        class LateService {}

        return { services: [LateService] };
      });
      const application = createApplication({ artifacts: [group as IArdorArtifactIndex] });
      await application.start();

      expect(group.resolveCalls).toBe(1);
      expect(
        application.get<object>({ key: BindingKeys.build<object>({ key: 'services.LateService' }) })
          .constructor.name,
      ).toBe('LateService');
    });

    test('checks the index it resolved', async () => {
      const group = new ResolvingGroup(async () => {
        return { services: [ForgottenService] };
      });
      const application = createApplication({ artifacts: [group as IArdorArtifactIndex] });

      const result = await RejectionUtility.rejectionOf({ task: application.start() });
      expect(result).toMatchObject({
        message: expect.stringMatching(
          /\[artifacts\] 'services' lists ForgottenService, which was never discovered/,
        ),
      });
    });

    test('does not resolve a group that carries content', async () => {
      const group = new ResolvingGroup(async () => {
        return { services: [ForgottenService] };
      });
      Object.assign(group, { content: { services: [IndexedService] } });
      const application = createApplication({ artifacts: [group as IArdorArtifactIndex] });
      await application.start();

      expect(group.resolveCalls).toBe(0);
    });

    // `ArtifactGroup.pick` builds a slice of another group: it keeps `resolve` and `kinds` and has no
    // `content` when its source group is resolved from source. `resolve()` returns only the picked kinds.
    test('resolves a picked slice and checks the kinds it keeps', async () => {
      const slice = new ResolvingGroup(async () => {
        @service()
        class PickedService {}

        return { services: [PickedService] };
      });
      Object.assign(slice, { kinds: ['services'] });
      const application = createApplication({ artifacts: [slice as IArdorArtifactIndex] });
      await application.start();

      expect(slice.resolveCalls).toBe(1);
      expect(
        application.get<object>({
          key: BindingKeys.build<object>({ key: 'services.PickedService' }),
        }).constructor.name,
      ).toBe('PickedService');
    });

    test('starts with an empty slice, which is not an error', async () => {
      const slice = new ResolvingGroup(async () => {
        return {};
      });
      Object.assign(slice, { kinds: ['controllers'] });
      const application = createApplication({ artifacts: [slice as IArdorArtifactIndex] });

      const result = await application.start();
      expect(result).toBeUndefined();
      expect(slice.resolveCalls).toBe(1);
    });

    test('lets a failing resolve stop the boot', async () => {
      const group = new ResolvingGroup(async () => {
        throw new Error('scan failed');
      });
      const application = createApplication({ artifacts: [group as IArdorArtifactIndex] });

      const result = await RejectionUtility.rejectionOf({ task: application.start() });
      expect(result).toMatchObject({ message: 'scan failed' });
    });
  });

  describe('with an index that holds an entry which is not a class', () => {
    // What a cycle leaves behind: a bundler's eager class list is built while the module of the class
    // is still evaluating, so the slot holds undefined.
    const withEntry = (entry: unknown): IArdorArtifactIndex => {
      return { services: [IndexedService, entry as never] };
    };

    test('names the kind, the position and the cause instead of a TypeError', async () => {
      const application = createApplication({ artifacts: [withEntry(undefined)] });

      const error = await RejectionUtility.rejectionOf({ task: application.start() });

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(TypeError);
      expect(String(error)).toContain(
        "[artifacts] 'services' lists an entry that is not a class (position 1)",
      );
      expect(String(error)).toContain('import cycle');
    });

    test('says so for null and for a value that is not a function', async () => {
      for (const entry of [null, 'IndexedService', 42]) {
        const application = createApplication({ artifacts: [withEntry(entry)] });

        const result = await RejectionUtility.rejectionOf({ task: application.start() });
        expect(String(result)).toContain(
          "[artifacts] 'services' lists an entry that is not a class (position 1)",
        );
      }
    });

    test('also checks the content of a group', async () => {
      const application = createApplication({
        artifacts: [new FakeArtifactGroup(withEntry(undefined)) as IArdorArtifactIndex],
      });

      const result = await RejectionUtility.rejectionOf({ task: application.start() });
      expect(String(result)).toContain('lists an entry that is not a class');
    });
  });
});
