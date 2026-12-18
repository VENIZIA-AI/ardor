import { BindingKeys } from '@venizia/ignis-inversion';
import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import { configuration, provide, service } from '#src/artifact/metadata';
import { CoreBindings, type IApplicationInfo, type IFeatureBase } from '#src/common/index';
import { RejectionUtility } from '@venizia/dev-configs/testing';

@configuration()
class InventoryConfiguration {
  @provide({ key: BindingKeys.build<unknown>({ key: 'test.features.inventory' }) })
  inventory() {
    return 'from the inventory feature';
  }
}

// Never decorated: a feature that lists it has lost its bindings.
class ForgottenConfiguration {}

@service()
class OrderLedgerService {}

class OrderService {}

// Never decorated: a feature that lists it under a defined type has lost its binding.
class ForgottenEmitter {}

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
        key: BindingKeys.build<string>({ key: 'test.features.inventory' }),
      }),
    ).toBe('from the inventory feature');
  });

  test('throws on two features with one name', async () => {
    const application = createApplication({ features: [inventory, { name: 'inventory' }] });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(/\[features\] Two features are named 'inventory'/),
    });
  });

  test('throws when a feature lists a configuration that was never discovered', async () => {
    const application = createApplication({
      features: [{ name: 'billing', configurations: [ForgottenConfiguration] }],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringMatching(
        /\[features\] 'billing' lists ForgottenConfiguration, which was never discovered/,
      ),
    });
  });

  test('binds the classes a feature lists in artifacts, which discovery found', async () => {
    const application = createApplication({
      features: [{ name: 'orders', artifacts: { services: [OrderLedgerService] } }],
    });
    await application.start();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.OrderLedgerService' }) }),
    ).toBeInstanceOf(OrderLedgerService);
  });

  test('throws when a feature lists a class in artifacts that was never discovered', async () => {
    const application = createApplication({
      features: [{ name: 'orders', artifacts: { services: [OrderService] } }],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringContaining(
        "[features] 'orders' lists OrderService in artifacts.services, which was never discovered | Decorate it with its stereotype and import its module before start()",
      ),
    });
  });

  test('throws when a feature lists a class of a defined type that was never discovered', async () => {
    const application = createApplication({
      features: [
        {
          name: 'orders',
          artifacts: { custom: { 'feature-index-emitter': [ForgottenEmitter] } },
        },
      ],
    });

    const result = await RejectionUtility.rejectionOf({ task: application.start() });
    expect(result).toMatchObject({
      message: expect.stringContaining(
        "[features] 'orders' lists ForgottenEmitter in artifacts.custom.feature-index-emitter, which was never discovered",
      ),
    });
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
        this.bind({ key: BindingKeys.build<unknown>({ key: 'test.features.inventory' }) }).toValue(
          'from bindContext',
        );
      }
    }

    const application = new OverridingApplication();
    await application.start();

    expect(
      application.get<string>({
        key: BindingKeys.build<string>({ key: 'test.features.inventory' }),
      }),
    ).toBe('from bindContext');
  });
});
