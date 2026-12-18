import { describe, expect, test } from 'bun:test';

import type {
  IIPCChannel,
  IIPCServer,
  IIPCContract,
  TIPCCommandArgs,
  TIPCCommandResult,
  TIPCContract,
  TIPCEventData,
  TIPCSchemaInput,
  TIPCSchemaOutput,
} from '../../../foreign/ipc/index.ts';
import { type ITheme, type IToken, type ITokenArgs, TestContract } from './ipc.fixture.ts';

type TEqual<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;

type TTestContract = TIPCContract<typeof TestContract>;

type TCommands = typeof TestContract.commands;

describe('IPCContract.define types', () => {
  test('infers the args, result and name of a command', () => {
    const args: TEqual<TTestContract['commands']['GET_TOKEN']['args'], ITokenArgs> = true;
    const result: TEqual<TTestContract['commands']['GET_TOKEN']['result'], IToken> = true;
    const name: TEqual<TTestContract['commands']['GET_TOKEN']['command'], 'test.get_token'> = true;

    expect([args, result, name]).toEqual([true, true, true]);
  });

  test('a command without request has undefined args', () => {
    const args: TEqual<TIPCCommandArgs<TCommands['PING']>, undefined> = true;
    const result: TEqual<TIPCCommandResult<TCommands['PING']>, boolean> = true;

    expect([args, result]).toEqual([true, true]);
  });

  test('infers the data and name of an event', () => {
    const data: TEqual<TIPCEventData<typeof TestContract.events.THEME_CHANGED>, ITheme> = true;
    const name: TEqual<TTestContract['events']['THEME_CHANGED']['event'], 'test.theme_changed'> =
      true;

    expect([data, name]).toEqual([true, true]);
  });

  test('reads the input and output of a schema', () => {
    type TSchema = TCommands['GET_TOKEN']['response']['schema'];

    const input: TEqual<TIPCSchemaInput<TSchema>, IToken> = true;
    const output: TEqual<TIPCSchemaOutput<TSchema>, IToken> = true;

    expect([input, output]).toEqual([true, true]);
  });

  test('keeps the literal version and fits IIPCContract', () => {
    const version: TEqual<TTestContract['version'], '1'> = true;
    const contract: IIPCContract = TestContract;

    expect([version, contract.version]).toEqual([true, '1']);
  });

  test('a wrong type does not pass', () => {
    // @ts-expect-error the args are { scope: string }, not { scope: number }
    const args: TEqual<TTestContract['commands']['GET_TOKEN']['args'], { scope: number }> = true;
    // @ts-expect-error the data of THEME_CHANGED is not a string
    const data: TEqual<TTestContract['events']['THEME_CHANGED']['data'], string> = true;

    expect([args, data]).toHaveLength(2);
  });
});

/** Never called: `bun check` proves a host cannot send data its contract's event refuses. */
export const refusesWrongEventData = (opts: { server: IIPCServer; channel: IIPCChannel }): void => {
  // @ts-expect-error mode is a string in THEME_CHANGED
  opts.server.broadcast({ configs: TestContract.events.THEME_CHANGED, data: { mode: 1 } });
  // @ts-expect-error mode is a string in THEME_CHANGED
  opts.channel.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 1 } });
};
