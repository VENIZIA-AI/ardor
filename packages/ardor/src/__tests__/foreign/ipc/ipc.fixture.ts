import { ConstClass } from '@venizia/ignis-helpers/common';
import { type IIPCEvent, IPCContract } from '../../../foreign/ipc/index.ts';
import { schemaOf } from './ipc.helper.ts';

export class TestCommands extends ConstClass {
  static readonly GET_TOKEN = 'test.get_token';
  static readonly PING = 'test.ping';
  static readonly NEVER = 'test.never';
}

export class TestEvents extends ConstClass {
  static readonly THEME_CHANGED = 'test.theme_changed';
}

export interface ITokenArgs {
  scope: string;
}

export interface IToken {
  token: string;
}

export interface ITheme {
  mode: string;
}

const isRecord = (value: unknown): value is object => {
  return typeof value === 'object' && value !== null;
};

export const isTokenArgs = (value: unknown): value is ITokenArgs => {
  return isRecord(value) && typeof Reflect.get(value, 'scope') === 'string';
};

const isToken = (value: unknown): value is IToken => {
  return isRecord(value) && typeof Reflect.get(value, 'token') === 'string';
};

const isTheme = (value: unknown): value is ITheme => {
  return isRecord(value) && typeof Reflect.get(value, 'mode') === 'string';
};

const isBoolean = (value: unknown): value is boolean => {
  return typeof value === 'boolean';
};

export const TestContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'The contract the foreign tests share.',
    commands: {
      GET_TOKEN: {
        command: TestCommands.GET_TOKEN,
        description: 'Gets a token for a scope.',
        request: { args: schemaOf({ check: isTokenArgs, path: ['scope'] }) },
        response: { schema: schemaOf({ check: isToken, path: ['token'] }) },
      },
      PING: {
        command: TestCommands.PING,
        description: 'Answers a boolean.',
        response: { schema: schemaOf({ check: isBoolean }) },
      },
      NEVER: {
        command: TestCommands.NEVER,
        description: 'Is never called.',
        response: { schema: schemaOf({ check: isBoolean }) },
      },
    },
    events: {
      THEME_CHANGED: {
        event: TestEvents.THEME_CHANGED,
        description: 'The theme changed.',
        schema: schemaOf({ check: isTheme, path: ['mode'] }),
      },
    },
  },
});

/** THEME_CHANGED with its data widened to `unknown`, so a test can send data the host's schema refuses. */
export const LooseThemeChanged: IIPCEvent = TestContract.events.THEME_CHANGED;

/** A contract whose only command may be called by `billing` alone. */
export const GuardedContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'A contract with one guarded command.',
    commands: {
      SECRET: {
        command: 'guarded.secret',
        description: 'Only billing may call it.',
        authorize: { remotes: ['billing'] },
        response: { schema: schemaOf({ check: isBoolean }) },
      },
    },
    events: {},
  },
});
