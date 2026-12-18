import 'reflect-metadata';

import { beforeEach, describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import {
  component,
  configuration,
  MetadataRegistry,
  provide,
  service,
} from '@venizia/ignis-kernel/metadata';
import { BindingKeys, BindingScopes } from '@venizia/ignis-inversion';
import type { IApplicationInfo } from '#src/common/index';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { restoreArtifactsAfterEach } from '#src/__tests__/support/artifact-registry';

class TestApplication extends TestArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'artifact-test', version: '1.0.0', description: 'stereotype registration' };
  }

  bindContext(): void {}
}

@service()
class DiscoveredService {
  greet(): string {
    return 'from the stereotype';
  }
}

@component()
class DiscoveredComponent {}

class UndecoratedService {}

let providedBuilds = 0;

@configuration()
class ProvidingConfiguration {
  @provide({ key: BindingKeys.build<unknown>({ key: 'test.provided.shared' }) })
  shared() {
    providedBuilds++;

    return { build: providedBuilds };
  }

  @provide({
    key: BindingKeys.build<unknown>({ key: 'test.provided.fresh' }),
    scope: BindingScopes.TRANSIENT,
  })
  fresh() {
    return { at: Symbol('fresh') };
  }
}

describe('AbstractArdorApplication.registerArtifacts', () => {
  let application: TestApplication;

  beforeEach(async () => {
    application = new TestApplication();
    await application.start();
  });

  test('binds a stereotyped class the application never listed', () => {
    const resolved = application.get<DiscoveredService>({
      key: BindingKeys.build<DiscoveredService>({ key: 'services.DiscoveredService' }),
    });

    expect(resolved).toBeInstanceOf(DiscoveredService);
    expect(resolved.greet()).toBe('from the stereotype');
  });

  test('keys the binding by namespace, so a component and a service do not collide', () => {
    expect(
      application.get<DiscoveredComponent>({
        key: BindingKeys.build<DiscoveredComponent>({ key: 'components.DiscoveredComponent' }),
      }),
    ).toBeInstanceOf(DiscoveredComponent);
  });

  test('resolves by class, which is what survives a minifier', () => {
    const key = application.getMetadataRegistry().getBindingKey({ target: DiscoveredService });

    expect(key).toBe(BindingKeys.build<unknown>({ key: 'services.DiscoveredService' }));
  });

  /**
   * The positive control. Every assertion above would also pass if `registerArtifacts` bound every
   * class it could reach, so one class that must NOT be bound proves the discovery list is what
   * decides - not the loop.
   */
  test('leaves an undecorated class unbound and unkeyed', () => {
    expect(
      application.getMetadataRegistry().getBindingKey({ target: UndecoratedService }),
    ).toBeUndefined();

    expect(() => {
      return application.get({
        key: BindingKeys.build<unknown>({ key: 'services.UndecoratedService' }),
      });
    }).toThrow();
  });

  /**
   * Precedence. A stereotype is what a class declares; `bindingList()` is what the APPLICATION
   * decided, by hand, for this build. The explicit one has to win, or an override is ignored with
   * nothing to show it was.
   */
  test('bindingList overrides a stereotype on the same key', async () => {
    class Replacement {
      readonly tag = 'from-bindingList';
    }

    class OverridingApplication extends TestApplication {
      override bindingList() {
        return { 'services.DiscoveredService': Replacement };
      }
    }

    const app = new OverridingApplication();
    await app.start();

    expect(
      app.get({ key: BindingKeys.build<unknown>({ key: 'services.DiscoveredService' }) }),
    ).toBeInstanceOf(Replacement);
  });

  test('binds as a singleton, so two resolves are one instance', () => {
    const first = application.get<DiscoveredService>({
      key: BindingKeys.build<DiscoveredService>({ key: 'services.DiscoveredService' }),
    });
    const second = application.get<DiscoveredService>({
      key: BindingKeys.build<DiscoveredService>({ key: 'services.DiscoveredService' }),
    });

    expect(first).toBe(second);
  });

  test('the discovery list is what the application reads', () => {
    const discovered = MetadataRegistry.getInstance().artifacts.list();

    expect(discovered).toContain(DiscoveredService);
    expect(discovered).toContain(DiscoveredComponent);
    expect(discovered).not.toContain(UndecoratedService);
  });

  // A transient data provider hands react-admin, the auth provider and each hook their own network
  // service, so a header or token set on one never reaches the others.
  test('binds a @provide method under its key, built once and shared', () => {
    const before = providedBuilds;
    const first = application.get<{ build: number }>({
      key: BindingKeys.build<{ build: number }>({ key: 'test.provided.shared' }),
    });

    expect(
      application.get<{ build: number }>({
        key: BindingKeys.build<{ build: number }>({ key: 'test.provided.shared' }),
      }),
    ).toBe(first);
    expect(providedBuilds - before).toBe(1);
  });

  test('a @provide scope is the method author to choose', () => {
    expect(MetadataRegistry.getInstance().artifacts.list()).toContain(ProvidingConfiguration);
    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'test.provided.fresh' }) }),
    ).not.toBe(
      application.get({ key: BindingKeys.build<unknown>({ key: 'test.provided.fresh' }) }),
    );
  });

  test('bindContext overrides a provided key', async () => {
    class OverridingApplication extends TestApplication {
      override bindContext(): void {
        this.bind({ key: BindingKeys.build<unknown>({ key: 'test.provided.shared' }) }).toValue(
          'from bindContext',
        );
      }
    }
    const overriding = new OverridingApplication();
    await overriding.start();

    expect(
      overriding.get<string>({ key: BindingKeys.build<string>({ key: 'test.provided.shared' }) }),
    ).toBe('from bindContext');
  });
});

// A minified build gives classes in different chunks one short name: both derive `services.e`, and
// the second silently replaced the first. The discovery list is process-wide, so each test puts it
// back for the files that run after.
describe('AbstractArdorApplication.registerArtifacts, derived key collisions', () => {
  restoreArtifactsAfterEach();

  // Two different classes named alike, as a minifier leaves them.
  const declareMinified = (opts: { binding?: { namespace: string; key: string } }) => {
    @service(opts.binding ? { binding: opts.binding } : {})
    class Minified {}

    return Minified;
  };

  test('throws when two different classes derive one key, naming the key and the fix', async () => {
    declareMinified({});
    declareMinified({});

    const result = await RejectionUtility.rejectionOf({ task: new TestApplication().start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[registerArtifacts\] Two classes derive the binding key 'services\.Minified'.*pin 'binding/,
      ),
    });
  });

  test('accepts two classes named alike when each pins its key', async () => {
    const first = declareMinified({ binding: { namespace: 'services', key: 'First' } });
    const second = declareMinified({ binding: { namespace: 'services', key: 'Second' } });

    const application = new TestApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.First' }) }),
    ).toBeInstanceOf(first);
    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.Second' }) }),
    ).toBeInstanceOf(second);
  });
});

// The discovery list is process-wide: each test puts it back for the files that run after.
describe('AbstractArdorApplication.registerArtifacts, the when condition', () => {
  const registry = MetadataRegistry.getInstance();

  restoreArtifactsAfterEach();

  test('does not bind a class whose when returns false', async () => {
    @service({
      when: () => {
        return false;
      },
    })
    class DevOnlyMock {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.isBound({ key: BindingKeys.build<unknown>({ key: 'services.DevOnlyMock' }) }),
    ).toBe(false);
    expect(() => {
      return application.get({ key: BindingKeys.build<unknown>({ key: 'services.DevOnlyMock' }) });
    }).toThrow();
    expect(MetadataRegistry.getInstance().artifacts.list()).toContain(DevOnlyMock);
  });

  test('binds a class whose when returns true, and calls when once with the application', async () => {
    const calls: Array<unknown> = [];

    @service({
      when: (opts) => {
        calls.push(opts.application);

        return true;
      },
    })
    class SelectedService {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.SelectedService' }) }),
    ).toBeInstanceOf(SelectedService);
    expect(calls).toEqual([application]);
  });

  test('applies to the component and configuration stereotypes too', async () => {
    @component({
      when: () => {
        return false;
      },
    })
    class SkippedComponent {}

    @configuration({
      when: () => {
        return false;
      },
    })
    class SkippedConfiguration {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.isBound({
        key: BindingKeys.build<unknown>({ key: 'components.SkippedComponent' }),
      }),
    ).toBe(false);
    expect(
      application.isBound({
        key: BindingKeys.build<unknown>({ key: 'configurations.SkippedConfiguration' }),
      }),
    ).toBe(false);
    expect(registry.artifacts.list()).toEqual(
      expect.arrayContaining([SkippedComponent, SkippedConfiguration]),
    );
  });

  test('skips the @provide methods of a class whose when returns false', async () => {
    @configuration({
      when: () => {
        return false;
      },
    })
    class SkippedProviders {
      @provide({ key: BindingKeys.build<unknown>({ key: 'test.when.skipped' }) })
      value() {
        return 'never';
      }
    }

    const application = new TestApplication();
    await application.start();

    expect(
      application.isBound({ key: BindingKeys.build<unknown>({ key: 'test.when.skipped' }) }),
    ).toBe(false);
    expect(registry.artifacts.provides({ target: SkippedProviders })).toHaveLength(1);
  });

  test('a class a when left out does not take part in the derived key collision check', async () => {
    const declare = (opts: { selected: boolean }) => {
      @service({
        when: () => {
          return opts.selected;
        },
      })
      class Twin {}

      return Twin;
    };

    declare({ selected: true });
    declare({ selected: false });

    const application = new TestApplication();
    await application.start();

    expect(application.isBound({ key: BindingKeys.build<unknown>({ key: 'services.Twin' }) })).toBe(
      true,
    );
  });

  test('a class a when left out is still discovered, so an index that lists it passes', async () => {
    @service({
      when: () => {
        return false;
      },
    })
    class ListedButSkipped {}

    class IndexedApplication extends TestApplication {
      override artifacts() {
        return [{ services: [ListedButSkipped] }];
      }
    }

    const application = new IndexedApplication();
    await application.start();

    expect(
      application.isBound({
        key: BindingKeys.build<unknown>({ key: 'services.ListedButSkipped' }),
      }),
    ).toBe(false);
  });

  test('a when that throws fails start and names the class', async () => {
    @service({
      when: () => {
        throw new Error('flag store is down');
      },
    })
    class FlaggedService {}

    const result = await RejectionUtility.rejectionOf({ task: new TestApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[ArtifactIndexHelper\] the `when` of FlaggedService threw \| flag store is down/,
      ),
    });
    expect(registry.artifacts.list()).toContain(FlaggedService);
  });

  test('an async when that resolves false leaves the class out', async () => {
    @service({
      when: async () => {
        return false;
      },
    })
    class AsyncSkipped {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.isBound({ key: BindingKeys.build<unknown>({ key: 'services.AsyncSkipped' }) }),
    ).toBe(false);
    expect(registry.artifacts.list()).toContain(AsyncSkipped);
  });

  test('an async when that resolves true binds the class', async () => {
    @service({
      when: async () => {
        return true;
      },
    })
    class AsyncSelected {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.isBound({ key: BindingKeys.build<unknown>({ key: 'services.AsyncSelected' }) }),
    ).toBe(true);
    expect(registry.artifacts.list()).toContain(AsyncSelected);
  });

  test('a by-hand registration binds the class whatever its when says', async () => {
    @service({
      when: () => {
        return false;
      },
    })
    class HandBound {}

    const application = new TestApplication();
    application.service(HandBound);
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.HandBound' }) }),
    ).toBeInstanceOf(HandBound);
  });
});

describe('AbstractArdorApplication.registerArtifacts, duplicate explicit keys', () => {
  const registry = MetadataRegistry.getInstance();

  restoreArtifactsAfterEach();

  const authKey = { namespace: 'services', key: 'auth' };

  test('throws when two different classes pin one key, naming both classes and the key', async () => {
    @service({ binding: authKey })
    class RealAuth {}

    @service({ binding: authKey })
    class MockAuth {}

    const result = await RejectionUtility.rejectionOf({ task: new TestApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'MockAuth' and 'RealAuth' both end on 'services\.auth'/),
    });
    expect(registry.artifacts.list()).toEqual(expect.arrayContaining([RealAuth, MockAuth]));
  });

  test('throws when a pinned key equals the key another class derives', async () => {
    @service()
    class Billing {}

    @service({ binding: { namespace: 'services', key: 'Billing' } })
    class PinnedBilling {}

    const result = await RejectionUtility.rejectionOf({ task: new TestApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(
        /'PinnedBilling' and 'Billing' both end on 'services\.Billing'/,
      ),
    });
    expect(registry.artifacts.list()).toEqual(expect.arrayContaining([Billing, PinnedBilling]));
  });

  test('accepts the pair when a when selects one of them', async () => {
    @service({
      binding: authKey,
      when: () => {
        return false;
      },
    })
    class MockAuth {}

    @service({ binding: authKey })
    class RealAuth {}

    const application = new TestApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.auth' }) }),
    ).toBeInstanceOf(RealAuth);
    expect(registry.artifacts.list()).toContain(MockAuth);
  });

  test('throws for two different classes that carry one name and pin one key', async () => {
    const declareFirst = () => {
      @service({ binding: authKey })
      class SameName {
        readonly first = 1;
      }

      return SameName;
    };

    const declareSecond = () => {
      @service({ binding: authKey })
      class SameName {
        readonly second = 2;
      }

      return SameName;
    };

    declareFirst();
    declareSecond();

    const result = await RejectionUtility.rejectionOf({ task: new TestApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'SameName' and 'SameName' both end on 'services\.auth'/),
    });
  });

  // A hot reload evaluates the module again: a new class, the same name and the same key.
  test('accepts a class declared again under its own name, and binds the later one', async () => {
    const declare = () => {
      @service({ binding: authKey })
      class ReloadedAuth {}

      return ReloadedAuth;
    };

    declare();
    const reloaded = declare();

    const application = new TestApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.auth' }) }),
    ).toBeInstanceOf(reloaded);
  });
});

describe('AbstractArdorApplication.bindingList, allowOverride false', () => {
  const registry = MetadataRegistry.getInstance();

  restoreArtifactsAfterEach();

  test('throws when bindingList would replace a stereotype declared allowOverride false', async () => {
    class Shared {}

    @service({ allowOverride: false })
    class Locked {}

    class ListingApplication extends TestApplication {
      override bindingList() {
        return { 'services.Locked': Shared };
      }
    }

    const result = await RejectionUtility.rejectionOf({ task: new ListingApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'services\.Locked'.*Locked.*Shared.*bindContext/),
    });
    expect(registry.artifacts.list()).toContain(Locked);
  });

  test('throws when bindingList would replace a by-hand registration declared allowOverride false', async () => {
    class Shared {}
    class ByHand {}

    class ListingApplication extends TestApplication {
      override bindingList() {
        return { 'services.ByHand': Shared };
      }
    }

    const application = new ListingApplication();
    application.service(ByHand, { allowOverride: false });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });

    expect(result).toMatchObject({ message: expect.stringMatching(/'services\.ByHand'.*ByHand/) });
  });

  test('throws when a discovered class of the same name as a locked by-hand one would replace it', async () => {
    const declare = () => {
      @service({ binding: { namespace: 'services', key: 'auth' } })
      class Same {
        readonly discovered = true;
      }

      return Same;
    };

    declare();

    class Same {
      readonly byHand = true;
    }

    const application = new TestApplication();
    application.service(Same, {
      binding: { namespace: 'services', key: 'auth' },
      allowOverride: false,
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'services\.auth' is held by Same/),
    });
  });

  test('throws when a discovered class would replace a by-hand registration declared allowOverride false', async () => {
    @service({ binding: { namespace: 'services', key: 'auth' } })
    class Discovered {}

    class ByHand {}

    const application = new TestApplication();
    application.service(ByHand, {
      binding: { namespace: 'services', key: 'auth' },
      allowOverride: false,
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'services\.auth'.*ByHand.*Discovered/),
    });
    expect(registry.artifacts.list()).toContain(Discovered);
  });

  test('throws when a subclass pinned to the key of a locked class would replace it', async () => {
    class Parent {}

    @service({ binding: { namespace: 'services', key: 'Parent' } })
    class Child extends Parent {}

    const application = new TestApplication();
    application.service(Parent, { allowOverride: false });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'services\.Parent' is held by Parent.*Child/),
    });
    expect(registry.artifacts.list()).toContain(Child);
  });

  test('throws when a different class of the same name, on the derived key, would replace a locked one', async () => {
    const declare = () => {
      @service()
      class Twin {
        readonly discovered = true;
      }

      return Twin;
    };

    declare();

    class Twin {
      readonly byHand = true;
    }

    const application = new TestApplication();
    application.service(Twin, { allowOverride: false });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(/'services\.Twin' is held by Twin/),
    });
  });

  test('bindContext still replaces a binding declared allowOverride false', async () => {
    class Shared {}

    @service({ allowOverride: false })
    class Locked {}

    class OverridingApplication extends TestApplication {
      override bindingList() {
        return {};
      }

      override bindContext(): void {
        this.bind({ key: BindingKeys.build<unknown>({ key: 'services.Locked' }) }).toClass(Shared);
      }
    }

    const application = new OverridingApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.Locked' }) }),
    ).toBeInstanceOf(Shared);
    expect(registry.artifacts.list()).toContain(Locked);
  });

  test('bindingList still replaces a stereotype that allows it', async () => {
    class Shared {}

    @service()
    class Open {}

    class ListingApplication extends TestApplication {
      override bindingList() {
        return { 'services.Open': Shared };
      }
    }

    const application = new ListingApplication();
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.Open' }) }),
    ).toBeInstanceOf(Shared);
    expect(registry.artifacts.list()).toContain(Open);
  });
});

describe('AbstractArdorApplication, swapping a registered class', () => {
  restoreArtifactsAfterEach();

  class EmailService {}

  const swapKey = BindingKeys.build<unknown>({ key: 'services.EmailService' });

  test('an unrelated class on the key of a registered one fails start', async () => {
    class FakeEmail {}

    class SwappingApplication extends TestApplication {
      override bindContext(): void {
        this.service(EmailService);
        this.service(FakeEmail, { binding: { namespace: 'services', key: 'EmailService' } });
      }
    }

    const result = await RejectionUtility.rejectionOf({ task: new SwappingApplication().start() });

    expect(result).toMatchObject({
      message: expect.stringMatching(
        /'FakeEmail' and 'EmailService' both end on 'services\.EmailService'/,
      ),
    });
  });

  test('a subclass on the key of a registered class replaces it', async () => {
    class FakeEmail extends EmailService {}

    class SwappingApplication extends TestApplication {
      override bindContext(): void {
        this.service(EmailService);
        this.service(FakeEmail, { binding: { namespace: 'services', key: 'EmailService' } });
      }
    }

    const application = new SwappingApplication();
    await application.start();

    expect(application.get({ key: swapKey })).toBeInstanceOf(FakeEmail);
  });

  test('bind().toClass() on the key replaces it whatever the class', async () => {
    class FakeEmail {}

    class SwappingApplication extends TestApplication {
      override bindContext(): void {
        this.service(EmailService);
        this.bind({ key: swapKey }).toClass(FakeEmail);
      }
    }

    const application = new SwappingApplication();
    await application.start();

    expect(application.get({ key: swapKey })).toBeInstanceOf(FakeEmail);
  });
});
