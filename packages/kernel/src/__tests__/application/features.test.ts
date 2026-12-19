import { BindingKey } from '@venizia/ignis-inversion';
import 'reflect-metadata';
import { BaseComponent } from '@venizia/ignis-kernel/component';

import { describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import { component, configuration, provide, service } from '#src/artifact/metadata';
import { CoreBindings, type IApplicationInfo, type IFeatureBase } from '#src/common/index';
import { Rejection } from '@venizia/dev-configs/testing';

@configuration()
class InventoryConfiguration {
  @provide({ key: BindingKey.build<unknown>({ key: 'test.features.inventory' }) })
  inventory() {
    return 'from the inventory feature';
  }
}

@service()
class OrderLedgerService {}

// Decorated, and listed by no feature and no index: nothing registers it.
@service()
class UnlistedFeatureService {}

const inventory: IFeatureBase = {
  name: 'inventory',
  configurations: [InventoryConfiguration],
  permissions: ['stock.read'],
};

const createApplication = (opts: { features: Array<IFeatureBase> }) => {
  class FeatureApplication extends TestArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'features', version: '1.0.0', description: 'feature modules' };
    }

    override features(): Array<IFeatureBase> {
      return opts.features;
    }

    bindContext(): void {}
  }

  return new FeatureApplication();
};

describe('AbstractArdorApplication.features', () => {
  test('binds the features under CoreBindings.FEATURES, in order', async () => {
    const commerce: IFeatureBase = { name: 'commerce' };
    const application = createApplication({ features: [inventory, commerce] });
    await application.start();

    expect(application.get<Array<IFeatureBase>>({ key: CoreBindings.FEATURES })).toEqual([
      inventory,
      commerce,
    ]);
  });

  test('binds an empty list when the application mounts none', async () => {
    const application = createApplication({ features: [] });
    await application.start();

    expect(application.get<Array<IFeatureBase>>({ key: CoreBindings.FEATURES })).toEqual([]);
  });

  test("binds what a feature's configuration provides", async () => {
    const application = createApplication({ features: [inventory] });
    await application.start();

    expect(
      application.get<string>({
        key: BindingKey.build<string>({ key: 'test.features.inventory' }),
      }),
    ).toBe('from the inventory feature');
  });

  test('throws on two features with one name', async () => {
    const application = createApplication({ features: [inventory, { name: 'inventory' }] });

    const result = await Rejection.of({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(/\[features\] Two features are named 'inventory'/),
    });
  });

  test('registers the classes a feature lists in artifacts', async () => {
    const application = createApplication({
      features: [{ name: 'orders', artifacts: { services: [OrderLedgerService] } }],
    });
    await application.start();

    expect(
      application.get({ key: BindingKey.build<unknown>({ key: 'services.OrderLedgerService' }) }),
    ).toBeInstanceOf(OrderLedgerService);
  });

  test('registers only what a feature lists: a decorated class nobody lists stays unbound', async () => {
    const application = createApplication({
      features: [{ name: 'orders', artifacts: { services: [OrderLedgerService] } }],
    });
    await application.start();

    expect(
      application.get({
        key: BindingKey.build<unknown>({ key: `services.${UnlistedFeatureService.name}` }),
        isOptional: true,
      }),
    ).toBeUndefined();
  });

  test('bindContext still overrides what a feature provides', async () => {
    class OverridingApplication extends TestArdorApplication {
      getAppInfo(): IApplicationInfo {
        return { name: 'features', version: '1.0.0', description: 'feature modules' };
      }

      override features(): Array<IFeatureBase> {
        return [inventory];
      }

      bindContext(): void {
        this.bind({ key: BindingKey.build<unknown>({ key: 'test.features.inventory' }) }).toValue(
          'from bindContext',
        );
      }
    }

    const application = new OverridingApplication();
    await application.start();

    expect(
      application.get<string>({
        key: BindingKey.build<string>({ key: 'test.features.inventory' }),
      }),
    ).toBe('from bindContext');
  });

  test('refuses a class in configurations that is no configuration, and names the feature', async () => {
    class PlainClass {}

    const application = createApplication({
      features: [{ name: 'plain', configurations: [PlainClass] }],
    });

    const result = await Rejection.of({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringContaining("[features] 'plain' lists PlainClass in configurations"),
    });
  });

  test('refuses a @component() class in configurations, which IGNIS would bind as a configuration', async () => {
    @component()
    class MistakenComponent extends BaseComponent {
      constructor() {
        super({ scope: MistakenComponent.name });
      }

      binding(): void {}
    }

    const application = createApplication({
      features: [{ name: 'mistaken', configurations: [MistakenComponent] }],
    });

    const result = await Rejection.of({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringContaining(
        "[features] 'mistaken' lists MistakenComponent in configurations",
      ),
    });
  });
});
