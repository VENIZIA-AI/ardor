import { type IIPCSchema, IPCContract, type TIPCContract } from '@venizia/ardor/host';
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

export class ShellCommands extends ConstClass {
  static readonly GET_AUTH_TOKEN = 'shell.get_auth_token';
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
        authorize: { remotes: ['inventory'] },
      },
    },
    events: {
      THEME_CHANGED: { event: ShellEvents.THEME_CHANGED, schema: schema({ check: isTheme }) },
    },
  },
});

export type TShellContract = TIPCContract<typeof ShellContract>;
