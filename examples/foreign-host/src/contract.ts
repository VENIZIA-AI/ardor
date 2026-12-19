import { type IIPCSchema, IPCContract, type TIPCContract } from '@venizia/ardor/host';
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

export class ShellCommands extends ConstClass {
  static readonly GET_AUTH_TOKEN = 'shell.get_auth_token';
}

export class InventoryCommands extends ConstClass {
  static readonly COUNT_ITEMS = 'inventory.count_items';
}

export class ShellEvents extends ConstClass {
  static readonly THEME_CHANGED = 'shell.theme_changed';
}

export class ShellThemes extends ConstClass {
  static readonly LIGHT = 'light';
  static readonly DARK = 'dark';
}

export type TShellTheme = TConstValue<typeof ShellThemes>;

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

const isToken = (value: unknown): value is { token: string } => {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'token') === 'string'
  );
};

/** The args of `COUNT_ITEMS`; a remote that serves the command narrows with it. */
export const isCountArgs = (value: unknown): value is { sku: string } => {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'sku') === 'string'
  );
};

const isCount = (value: unknown): value is { sku: string; count: number } => {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'sku') === 'string' &&
    typeof Reflect.get(value, 'count') === 'number'
  );
};

const isTheme = (value: unknown): value is { mode: TShellTheme } => {
  return (
    typeof value === 'object' && value !== null && ShellThemes.isValid(Reflect.get(value, 'mode'))
  );
};

/** What the shell serves and sends: the remote imports this file for its types. */
export const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      GET_AUTH_TOKEN: {
        command: ShellCommands.GET_AUTH_TOKEN,
        response: { schema: schema({ check: isToken }) },
        authorize: {
          remotes: ['inventory', 'notes', 'stock', 'tally', 'counter', 'ledger', 'console'],
        },
      },
    },
    events: {
      THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: schema({ check: isTheme }) },
    },
  },
});

/** What the remote serves: the host calls it with a typed channel, the remote's controller checks the args. */
export const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    commands: {
      COUNT_ITEMS: {
        command: InventoryCommands.COUNT_ITEMS,
        request: { args: schema({ check: isCountArgs }) },
        response: { schema: schema({ check: isCount }) },
      },
    },
    events: {},
  },
});

export type TShellContract = TIPCContract<typeof ShellContract>;
