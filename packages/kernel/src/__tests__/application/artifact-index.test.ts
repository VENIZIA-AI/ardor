import type { IArtifactGroup, IArtifactIndex, TArtifactIndexInput } from '@venizia/ignis-kernel';
import { BaseComponent } from '@venizia/ignis-kernel/component';
import { ArtifactTypes } from '@venizia/ignis-kernel/metadata';
import { BindingKey, BindingScopes } from '@venizia/ignis-inversion';
import 'reflect-metadata';

import { afterEach, describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import { LogWatch } from '../support/log-watch.ts';
import { component, service } from '#src/artifact/metadata';
import type { IApplicationInfo } from '#src/common/index';
import { Rejection } from '@venizia/dev-configs/testing';

@service()
class IndexedService {}

@component()
class IndexedComponent extends BaseComponent {
  constructor() {
    super({ scope: IndexedComponent.name });
  }

  binding(): void {}
}

const transientEmitter = ArtifactTypes.define({
  type: 'artifact-index-emitter',
  namespace: 'artifact-index-emitters',
  scope: BindingScopes.TRANSIENT,
});

@transientEmitter()
class IndexedEmitter {}

@transientEmitter({ scope: BindingScopes.SINGLETON })
class SingletonEmitter {}

// Decorated, and listed by no index in this file: an application registers nothing it was not given.
@service()
class UnlistedIndexService {}

const generated: IArtifactIndex = {
  dataSources: [],
  components: [],
  repositories: [],
  services: [IndexedService],
  controllers: [],
};

const createApplication = (opts: { artifacts?: TArtifactIndexInput }) => {
  class IndexedApplication extends TestArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'artifact-index', version: '1.0.0', description: 'what artifacts() lists' };
    }

    override artifacts(): TArtifactIndexInput {
      return opts.artifacts ?? super.artifacts();
    }

    bindContext(): void {}
  }

  return new IndexedApplication();
};

const keyOf = (opts: { key: string }) => {
  return BindingKey.build<unknown>(opts);
};

// What IGNIS's `ArtifactGroup` looks like to a reader: a brand, the folder and module it came from,
// a flat index as `content` when a bundler plugin inlined it, and `resolve` when it did not. Its kind
// fields throw, so a walker that reads `group.services` fails the boot.
class FakeArtifactGroup implements IArtifactGroup {
  readonly isArtifactGroup = true as const;
  readonly folder: string | undefined = undefined;
  readonly site: string | undefined = undefined;
  resolveCalls = 0;

  constructor(
    readonly content: IArtifactIndex | undefined,
    private readonly resolver?: () => Promise<IArtifactIndex>,
  ) {}

  async resolve(): Promise<IArtifactIndex> {
    this.resolveCalls++;

    return this.resolver ? this.resolver() : {};
  }

  get services(): never {
    throw new Error('a group has no services until it is resolved');
  }
}

describe('AbstractArdorApplication.artifacts', () => {
  afterEach(() => {
    LogWatch.restore();
  });

  test('registers what it lists', async () => {
    const application = createApplication({
      artifacts: { ...generated, components: [IndexedComponent] },
    });
    await application.start();

    expect(application.get({ key: keyOf({ key: 'services.IndexedService' }) })).toBeInstanceOf(
      IndexedService,
    );
    expect(application.get({ key: keyOf({ key: 'components.IndexedComponent' }) })).toBeInstanceOf(
      IndexedComponent,
    );
  });

  test('does not register a decorated class it does not list', async () => {
    const application = createApplication({ artifacts: generated });
    await application.start();

    expect(
      application.get({ key: keyOf({ key: 'services.UnlistedIndexService' }), isOptional: true }),
    ).toBeUndefined();
  });

  test('an application that lists nothing registers nothing, and says which decorated classes it left out', async () => {
    const warn = LogWatch.on({ scope: 'IndexedApplication', method: 'warn' });
    const application = createApplication({});
    await application.start();

    expect(
      application.get({ key: keyOf({ key: 'services.IndexedService' }), isOptional: true }),
    ).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('did not register');
    expect(String(warn.mock.calls[0]?.[0])).toContain('IndexedService');
  });

  test('lists the classes it left out at debug, not warn, once it registered something', async () => {
    const warn = LogWatch.on({ scope: 'IndexedApplication', method: 'warn' });
    const debug = LogWatch.on({ scope: 'IndexedApplication', method: 'debug' });
    const application = createApplication({ artifacts: { components: [IndexedComponent] } });
    await application.start();

    expect(warn).not.toHaveBeenCalled();
    const left = debug.mock.calls
      .map((call) => {
        return String(call[0]);
      })
      .find((line) => {
        return line.includes('did not register');
      });

    expect(left).toContain('IndexedService');
  });

  test('reads every index of an array', async () => {
    const application = createApplication({
      artifacts: [generated, { components: [IndexedComponent] }],
    });
    await application.start();

    expect(application.get({ key: keyOf({ key: 'services.IndexedService' }) })).toBeInstanceOf(
      IndexedService,
    );
    expect(application.get({ key: keyOf({ key: 'components.IndexedComponent' }) })).toBeInstanceOf(
      IndexedComponent,
    );
  });

  test('registers a { when, index } entry only when when answers true', async () => {
    const left = createApplication({
      artifacts: [
        {
          when: () => {
            return false;
          },
          index: { services: [IndexedService] },
        },
      ],
    });
    const taken = createApplication({
      artifacts: [
        {
          when: () => {
            return true;
          },
          index: { services: [IndexedService] },
        },
      ],
    });
    await left.start();
    await taken.start();

    expect(
      left.get({ key: keyOf({ key: 'services.IndexedService' }), isOptional: true }),
    ).toBeUndefined();
    expect(taken.get({ key: keyOf({ key: 'services.IndexedService' }) })).toBeInstanceOf(
      IndexedService,
    );
  });

  test('binds a class of a defined type with the scope of its definition', async () => {
    const application = createApplication({
      artifacts: { custom: { 'artifact-index-emitter': [IndexedEmitter] } },
    });
    await application.start();

    const key = BindingKey.build<object>({ key: 'artifact-index-emitters.IndexedEmitter' });
    expect(application.get<object>({ key })).toBeInstanceOf(IndexedEmitter);
    expect(application.get<object>({ key })).not.toBe(application.get<object>({ key }));
  });

  test('a class that sets its own scope keeps it over the scope of its type', async () => {
    const application = createApplication({
      artifacts: { custom: { 'artifact-index-emitter': [SingletonEmitter] } },
    });
    await application.start();

    const key = BindingKey.build<object>({ key: 'artifact-index-emitters.SingletonEmitter' });
    expect(application.get<object>({ key })).toBe(application.get<object>({ key }));
  });

  describe('with a group', () => {
    test('registers the content a build inlined, without resolving it', async () => {
      const group = new FakeArtifactGroup({ services: [IndexedService] }, async () => {
        return { services: [UnlistedIndexService] };
      });
      const application = createApplication({ artifacts: group });
      await application.start();

      expect(group.resolveCalls).toBe(0);
      expect(application.get({ key: keyOf({ key: 'services.IndexedService' }) })).toBeInstanceOf(
        IndexedService,
      );
    });

    test('resolves a group with no content before registering, so a class nothing imported is bound', async () => {
      const group = new FakeArtifactGroup(undefined, async () => {
        @service()
        class LateService {}

        return { services: [LateService] };
      });
      const application = createApplication({ artifacts: group });
      await application.start();

      expect(group.resolveCalls).toBe(1);
      expect(
        application.get<object>({ key: BindingKey.build<object>({ key: 'services.LateService' }) })
          .constructor.name,
      ).toBe('LateService');
    });

    test('refuses a group that resolves to no class, as IGNIS does', async () => {
      const group = new FakeArtifactGroup(undefined, async () => {
        return {};
      });
      const application = createApplication({ artifacts: group });

      const result = await Rejection.of({ task: application.start() });
      expect(result).toMatchObject({ message: expect.stringMatching(/resolved to no class/) });
      expect(group.resolveCalls).toBe(1);
    });

    test('lets a failing resolve stop the boot', async () => {
      const group = new FakeArtifactGroup(undefined, async () => {
        throw new Error('scan failed');
      });
      const application = createApplication({ artifacts: group });

      const result = await Rejection.of({ task: application.start() });
      expect(result).toMatchObject({ message: 'scan failed' });
    });
  });

  // The app's own list is what `AutoArtifacts` builds: its own src. A class of a shared package is in none of it. A fake group stands in for `ArtifactGroup`: the plugin that fills a real one is tested in IGNIS.
  describe('a decorated class of a shared package', () => {
    @service()
    class SharedService {}

    const sharedKey = keyOf({ key: 'services.SharedService' });

    class SharedApplication extends TestArdorApplication {
      getAppInfo(): IApplicationInfo {
        return { name: 'shared', version: '1.0.0', description: 'a class of a shared package' };
      }

      override artifacts(): TArtifactIndexInput {
        return [generated];
      }

      bindContext(): void {}
    }

    test("is not bound when only the app's own list is returned, and the error names the key", async () => {
      const application = new SharedApplication();
      await application.start();

      const result = await Rejection.of({
        task: Promise.resolve().then(() => {
          return application.get({ key: sharedKey });
        }),
      });
      expect(result).toMatchObject({ message: expect.stringContaining('services.SharedService') });
    });

    test('is bound when the shared package lists it in a group beside the own list', async () => {
      class GroupApplication extends SharedApplication {
        override artifacts(): TArtifactIndexInput {
          return [generated, new FakeArtifactGroup({ services: [SharedService] })];
        }
      }
      const application = new GroupApplication();
      await application.start();

      expect(application.get({ key: sharedKey })).toBeInstanceOf(SharedService);
    });

    test('is bound when bindContext() registers it by hand', async () => {
      class HandApplication extends SharedApplication {
        override bindContext(): void {
          this.service(SharedService);
        }
      }
      const application = new HandApplication();
      await application.start();

      expect(application.get({ key: sharedKey })).toBeInstanceOf(SharedService);
    });
  });
});
