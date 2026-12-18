import type { TArtifactIndexInput } from '@venizia/ignis-kernel';
import { BindingKey } from '@venizia/ignis-inversion';
import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';

import { TestArdorApplication } from './test-application.ts';
import { service } from '#src/artifact/metadata';
import type { IApplicationInfo } from '#src/common/index';

@service()
class ShellLedgerService {}

@service()
class InventoryStockService {}

const create = (opts: { name: string; artifacts: TArtifactIndexInput }) => {
  class PageApplication extends TestArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: opts.name, version: '1.0.0', description: 'one application of a page' };
    }

    override artifacts(): TArtifactIndexInput {
      return opts.artifacts;
    }

    bindContext(): void {}
  }

  return new PageApplication();
};

const createShell = () => {
  return create({ name: 'shell', artifacts: { services: [ShellLedgerService] } });
};

const createInventory = () => {
  return create({ name: 'inventory', artifacts: { services: [InventoryStockService] } });
};

const isBound = (opts: { application: TestArdorApplication; name: string }) => {
  const { application, name } = opts;

  return (
    application.get({
      key: BindingKey.build<unknown>({ key: `services.${name}` }),
      isOptional: true,
    }) !== undefined
  );
};

describe('two applications on one page, each a container of its own', () => {
  test('the shell started first binds only its classes, and so does the remote', async () => {
    const shell = createShell();
    const inventory = createInventory();
    await shell.start();
    await inventory.start();

    expect(isBound({ application: shell, name: ShellLedgerService.name })).toBe(true);
    expect(isBound({ application: shell, name: InventoryStockService.name })).toBe(false);
    expect(isBound({ application: inventory, name: InventoryStockService.name })).toBe(true);
    expect(isBound({ application: inventory, name: ShellLedgerService.name })).toBe(false);
  });

  test('the remote started first changes nothing', async () => {
    const inventory = createInventory();
    const shell = createShell();
    await inventory.start();
    await shell.start();

    expect(isBound({ application: shell, name: InventoryStockService.name })).toBe(false);
    expect(isBound({ application: inventory, name: ShellLedgerService.name })).toBe(false);
  });

  test('two instances of one remote each bind its classes, and the shell binds neither', async () => {
    const first = createInventory();
    const second = createInventory();
    const shell = createShell();
    await first.start();
    await shell.start();
    await second.start();

    expect(isBound({ application: first, name: InventoryStockService.name })).toBe(true);
    expect(isBound({ application: second, name: InventoryStockService.name })).toBe(true);
    expect(isBound({ application: shell, name: InventoryStockService.name })).toBe(false);
  });
});
