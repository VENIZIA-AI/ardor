import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';
import { BindingKeys, BindingScopes, inject } from '@venizia/ignis-inversion';

import { TestArdorApplication } from './test-application.ts';
import { service } from '#src/artifact/metadata';
import { HttpDataSource, HttpRepository } from '#src/repository/index';
import type { IApplicationInfo } from '#src/common/index';

class APIClient extends HttpDataSource {
  constructor() {
    super({ baseUrl: 'https://api.example.com' });
  }
}

class OrderRepository extends HttpRepository<{ id: string }> {
  constructor(@inject({ target: APIClient }) dataSource: APIClient) {
    super({ dataSource, resource: 'orders' });
  }
}

class AuditService {}

@service({ scope: BindingScopes.TRANSIENT })
class TransientAuditService {}

class ManualApplication extends TestArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'manual', version: '1.0.0', description: 'registration by hand' };
  }

  bindContext(): void {
    this.dataSource(APIClient);
    this.repository(OrderRepository);
    this.service(AuditService, { binding: { namespace: 'services', key: 'audit' } });
  }
}

const started = async () => {
  const application = new ManualApplication();
  await application.start();

  return application;
};

describe('registration by hand', () => {
  test('each kind binds under its namespace and the class name', async () => {
    const application = await started();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'datasources.APIClient' }) }),
    ).toBeInstanceOf(APIClient);
    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'repositories.OrderRepository' }) }),
    ).toBeInstanceOf(OrderRepository);
  });

  // The key is recorded on the class, so `@inject({ target })` resolves a class registered by hand.
  test('@inject({ target }) resolves a class registered by hand', async () => {
    const result = await started();
    const repository = result.get<OrderRepository>({
      key: BindingKeys.build<OrderRepository>({ key: 'repositories.OrderRepository' }),
    });

    expect(repository.dataSource).toBeInstanceOf(APIClient);
  });

  test('the key recorded on the class is the one it was bound under', async () => {
    const application = await started();

    expect(application.getMetadataRegistry().getBindingKey({ target: AuditService })).toBe(
      BindingKeys.build<unknown>({ key: 'services.audit' }),
    );
    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.audit' }) }),
    ).toBeInstanceOf(AuditService);
  });

  test('singleton by default, since a hook resolves on every render', async () => {
    const application = await started();

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'repositories.OrderRepository' }) }),
    ).toBe(
      application.get({ key: BindingKeys.build<unknown>({ key: 'repositories.OrderRepository' }) }),
    );
  });

  test('scope declared on the class is kept by a registration by hand', async () => {
    const application = await started();
    application.service(TransientAuditService, {
      binding: { namespace: 'services', key: 'transient' },
    });

    expect(
      application.get({ key: BindingKeys.build<unknown>({ key: 'services.transient' }) }),
    ).not.toBe(application.get({ key: BindingKeys.build<unknown>({ key: 'services.transient' }) }));
  });

  test('allowOverride: false refuses to replace a binding with another class', async () => {
    const application = await started();
    const Replacement = Object.defineProperty(
      class extends HttpRepository<{ id: string }> {
        readonly replacement = true;
      },
      'name',
      { value: OrderRepository.name },
    );

    expect(() => {
      return application.repository(Replacement, { allowOverride: false });
    }).toThrow(/Binding key already registered: 'repositories\.OrderRepository'/);
  });

  // The same class again is the hot-reload case: it is the one declaration, so there is nothing to refuse.
  test('allowOverride: false lets the same class register again', async () => {
    const application = await started();

    expect(() => {
      return application.repository(OrderRepository, { allowOverride: false });
    }).not.toThrow();
  });
});
