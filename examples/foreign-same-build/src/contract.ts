import { type IIPCSchema, IPCContract } from '@venizia/ardor/host';
import { ConstClass } from '@venizia/ignis-helpers/common';

export class ShellCommands extends ConstClass {
  static readonly NAVIGATE = 'shell.navigate';
}

export class ModuleCommands extends ConstClass {
  static readonly INVENTORY_COUNT = 'inventory.count';
  static readonly BILLING_COUNT = 'billing.count';
}

/** The shell paths a module may ask for: `/merchant/<current merchant>/<module><path>`. */
export class ShellModules extends ConstClass {
  static readonly INVENTORY = 'inventory';
  static readonly BILLING = 'billing';
  static readonly SETTINGS = 'settings';
}

const schema = <T>(opts: { check: (value: unknown) => value is T }): IIPCSchema<T> => {
  return {
    '~standard': {
      version: 1,
      vendor: 'foreign-example',
      validate: (value) => {
        return opts.check(value) ? { value } : { issues: [{ message: 'does not match' }] };
      },
    },
  };
};

const isRecord = (value: unknown): value is object => {
  return typeof value === 'object' && value !== null;
};

export const isNavigateArgs = (value: unknown): value is { module: string; path: string } => {
  return (
    isRecord(value) &&
    ShellModules.isValid(Reflect.get(value, 'module')) &&
    typeof Reflect.get(value, 'path') === 'string'
  );
};

const isOpened = (value: unknown): value is { isOpened: boolean } => {
  return isRecord(value) && typeof Reflect.get(value, 'isOpened') === 'boolean';
};

const isCount = (value: unknown): value is { count: number } => {
  return isRecord(value) && typeof Reflect.get(value, 'count') === 'number';
};

/** What the shell serves: a module asks it to open a screen, because the shell owns the address bar. */
export const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the shell serves.',
    commands: {
      NAVIGATE: {
        command: ShellCommands.NAVIGATE,
        description: 'Opens a screen of the shell or of a module, by module name and path.',
        request: { args: schema({ check: isNavigateArgs }) },
        response: { schema: schema({ check: isOpened }) },
        scope: { values: ['shell.navigate'] },
      },
    },
    events: {},
  },
});

export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the inventory module serves.',
    commands: {
      COUNT: {
        command: ModuleCommands.INVENTORY_COUNT,
        description: 'Counts the items of the inventory.',
        response: { schema: schema({ check: isCount }) },
      },
    },
    events: {},
  },
});

export const BillingContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'What the billing module serves.',
    commands: {
      COUNT: {
        command: ModuleCommands.BILLING_COUNT,
        description: 'Counts the invoices.',
        response: { schema: schema({ check: isCount }) },
      },
    },
    events: {},
  },
});
