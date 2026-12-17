import { afterEach, describe, expect, test } from 'bun:test';

import { DurationUnits, HTTP, type IDuration } from '@venizia/ignis-helpers/common';

import {
  DirectIPCCarrier,
  type IIPCErrorContext,
  IPCChannel,
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCErrors,
} from '../../ipc';
import {
  GuardedContract,
  isTokenArgs,
  LooseThemeChanged,
  TestCommands,
  TestContract,
} from './ipc.fixture';
import { expectIPCError, flush, rejectionOf } from './ipc.helper';

const opened: IPCChannel[] = [];

const THEME_CHANGED = TestContract.events.THEME_CHANGED;

/** The host validates, the remote validates nothing; `errors` collects what the host's `onError` hears. */
const open = (
  opts: { errors?: IIPCErrorContext[] } = {},
): { host: IPCChannel; remote: IPCChannel } => {
  const { parent, child } = DirectIPCCarrier.pair();
  const host = new IPCChannel({
    remote: 'billing',
    carrier: parent,
    contract: TestContract,
    isValidating: true,
    onError: (context) => {
      opts.errors?.push(context);
    },
  });
  const remote = new IPCChannel({
    remote: 'host',
    carrier: child,
    contract: TestContract,
  });

  opened.push(host, remote);

  return { host, remote };
};

const never = (): Promise<never> => {
  return new Promise(() => {});
};

const later = <T>(opts: { ms: number; value: T }): Promise<T> => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(opts.value);
    }, opts.ms);
  });
};

afterEach(() => {
  for (const channel of opened) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  opened.length = 0;
});

describe('IPCChannel commands', () => {
  test('invoke answers what the handler returns, with the remote name and the args', async () => {
    const { host, remote } = open();
    const seen: unknown[] = [];

    host.handle({
      command: TestCommands.GET_TOKEN,
      handler: ({ args, remote: caller }) => {
        seen.push(args, caller);

        return { token: 'abc' };
      },
    });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(result).toEqual({ token: 'abc' });
    expect(seen).toEqual([{ scope: 'read' }, 'billing']);
    expect(host.status).toBe(IPCChannelStatuses.CONNECTED);
  });

  test('a second handler of the same command replaces the first', async () => {
    const { host, remote } = open();

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        return false;
      },
    });
    host.handle({
      command: TestCommands.PING,
      handler: () => {
        return true;
      },
    });

    const result = await remote.invoke({ command: TestCommands.PING });

    expect(result).toBe(true);
  });

  test('an unknown command rejects with 501 ipc.command_unknown', async () => {
    const { remote } = open();

    await expectIPCError({
      task: remote.invoke({ command: 'test.unknown' }),
      statusCode: HTTP.ResultCodes.RS_5.NotImplemented,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });
  });

  test('a remote outside authorize.remotes gets 403; a listed remote passes', async () => {
    const { host, remote } = open();

    host.handle({
      command: TestCommands.PING,
      authorize: { remotes: ['other'] },
      handler: () => {
        return true;
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_4.Forbidden,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });

    host.handle({
      command: TestCommands.PING,
      authorize: { remotes: ['billing'] },
      handler: () => {
        return true;
      },
    });

    const result = await remote.invoke({ command: TestCommands.PING });

    expect(result).toBe(true);
  });

  test('a handler that throws gives 500 ipc.handler_failed without its text, and onError hears it', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        throw new Error('db password is hunter2');
      },
    });

    const error = await rejectionOf({ task: remote.invoke({ command: TestCommands.PING }) });

    expect(error).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      normalized: { code: IPCErrorCodes.HANDLER_FAILED },
    });
    expect(String(error instanceof Error ? error.message : error)).not.toContain('hunter2');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ remote: 'billing', command: TestCommands.PING });
    expect(errors[0]?.error instanceof Error ? errors[0].error.message : '').toContain('hunter2');
  });

  test('an IPC error a handler throws crosses as it is and is not reported', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        throw IPCErrors.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_4.Forbidden,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
    expect(errors).toEqual([]);
  });
});

describe('IPCChannel validation (host side)', () => {
  test('invalid args are 422 naming the path, and the handler is not called', async () => {
    const { host, remote } = open();
    const calls: unknown[] = [];

    host.handle({
      command: TestCommands.GET_TOKEN,
      handler: ({ args }) => {
        calls.push(args);

        return { token: isTokenArgs(args) ? args.scope : 'none' };
      },
    });

    const error = await rejectionOf({
      task: remote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 4242 } }),
    });

    expect(error).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
      normalized: { code: IPCErrorCodes.INVALID },
    });
    expect(error instanceof Error ? error.message : '').toContain('scope');
    expect(error instanceof Error ? error.message : '').not.toContain('4242');
    expect(calls).toEqual([]);

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(result).toEqual({ token: 'read' });
    expect(calls).toEqual([{ scope: 'read' }]);
  });

  test('an invalid result of a command the host invoked is 422', async () => {
    const { host, remote } = open();

    remote.handle({
      command: TestCommands.GET_TOKEN,
      handler: () => {
        return { token: 42 };
      },
    });

    await expectIPCError({
      task: host.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } }),
      statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
      code: IPCErrorCodes.INVALID,
    });
  });

  test('the remote side validates nothing', async () => {
    const { host, remote } = open();

    host.handle({
      command: TestCommands.GET_TOKEN,
      handler: () => {
        return { token: 42 };
      },
    });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(result).toEqual({ token: 42 });
  });
});

describe('IPCChannel timeout and cancel', () => {
  test('a handler that never answers rejects with 504 after the timeout; one that answers in 10 ms passes', async () => {
    const { host, remote } = open();
    const timeout: IDuration = { unit: DurationUnits.MILLISECOND, value: 30 };

    host.handle({ command: TestCommands.NEVER, handler: never });
    host.handle({
      command: TestCommands.PING,
      handler: () => {
        return later({ ms: 10, value: true });
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.NEVER, timeout }),
      statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
      code: IPCErrorCodes.TIMEOUT,
    });

    const result = await remote.invoke({ command: TestCommands.PING, timeout });

    expect(result).toBe(true);
  });

  test('aborting the signal rejects at once with 499', async () => {
    const { host, remote } = open();
    const controller = new AbortController();

    host.handle({ command: TestCommands.NEVER, handler: never });

    const task = remote.invoke({ command: TestCommands.NEVER, signal: controller.signal });

    controller.abort();

    await expectIPCError({
      task,
      statusCode: IPCErrors.CLIENT_CLOSED_REQUEST,
      code: IPCErrorCodes.CANCELLED,
    });
  });

  test('an already aborted signal rejects with 499 and sends nothing', async () => {
    const { host, remote } = open();
    const calls: unknown[] = [];

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        calls.push('called');

        return true;
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.PING, signal: AbortSignal.abort() }),
      statusCode: IPCErrors.CLIENT_CLOSED_REQUEST,
      code: IPCErrorCodes.CANCELLED,
    });
    await flush();

    expect(calls).toEqual([]);
  });
});

describe('IPCChannel close', () => {
  test('a closed channel rejects at once with 503 and keeps its reason', async () => {
    const { remote } = open();

    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });

    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(remote.reason).toBe(IPCCloseReasons.HOST_CLOSED);

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('close rejects every call still waiting with 503', async () => {
    const { host, remote } = open();

    host.handle({ command: TestCommands.NEVER, handler: never });

    const first = rejectionOf({ task: remote.invoke({ command: TestCommands.NEVER }) });
    const second = rejectionOf({ task: remote.invoke({ command: TestCommands.NEVER }) });

    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });

    const errors = await Promise.all([first, second]);

    expect(errors).toMatchObject([
      {
        statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
        normalized: { code: IPCErrorCodes.CHANNEL_CLOSED },
      },
      {
        statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
        normalized: { code: IPCErrorCodes.CHANNEL_CLOSED },
      },
    ]);
  });

  test('the other end closes with PEER_CLOSED when this end closes', () => {
    const { host, remote } = open();

    host.close({ reason: IPCCloseReasons.HOST_CLOSED });

    expect(host.reason).toBe(IPCCloseReasons.HOST_CLOSED);
    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(remote.reason).toBe(IPCCloseReasons.PEER_CLOSED);
  });

  test('close aborts the signal of a handler still running', async () => {
    const { host, remote } = open();
    const signals: AbortSignal[] = [];

    host.handle({
      command: TestCommands.NEVER,
      handler: ({ signal }) => {
        signals.push(signal);

        return never();
      },
    });

    const task = rejectionOf({ task: remote.invoke({ command: TestCommands.NEVER }) });

    await flush();
    host.close({ reason: IPCCloseReasons.HOST_CLOSED });
    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });

    const error = await task;

    expect(
      signals.map((signal) => {
        return signal.aborted;
      }),
    ).toEqual([true]);
    expect(error).toMatchObject({ normalized: { code: IPCErrorCodes.CHANNEL_CLOSED } });
  });
});

describe('IPCChannel events', () => {
  test('listen receives emitted data until it unsubscribes', async () => {
    const { host, remote } = open();
    const received: unknown[] = [];
    const unsubscribe = remote.listen({
      event: THEME_CHANGED.event,
      handler: ({ data, remote: sender }) => {
        received.push(data, sender);
      },
    });

    host.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }, 'host']);

    unsubscribe();
    host.emit({ configs: THEME_CHANGED, data: { mode: 'light' } });
    await flush();

    expect(received).toHaveLength(2);
  });

  test('the host drops an event whose data breaks the schema and tells onError; a valid one passes', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });
    const received: unknown[] = [];

    host.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);
      },
    });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      remote: 'billing',
      event: THEME_CHANGED.event,
      error: { statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity },
    });
    expect(errors[0]?.error instanceof Error ? errors[0].error.message : '').toContain('mode');
  });

  test('an event handler that throws or rejects goes to onError; the other handlers still run', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });
    const received: unknown[] = [];

    host.listen({
      event: THEME_CHANGED.event,
      handler: () => {
        throw new Error('sync failure');
      },
    });
    host.listen({
      event: THEME_CHANGED.event,
      handler: () => {
        return Promise.reject(new Error('async failure'));
      },
    });
    host.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);
      },
    });

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }]);
    expect(
      errors.map((context) => {
        return context.error instanceof Error ? context.error.message : '';
      }),
    ).toEqual(['sync failure', 'async failure']);
  });

  test('an event handler that throws with no onError is dropped', async () => {
    const { parent, child } = DirectIPCCarrier.pair();
    const host = new IPCChannel({ remote: 'billing', carrier: parent });
    const remote = new IPCChannel({ remote: 'host', carrier: child });
    const received: unknown[] = [];

    opened.push(host, remote);
    host.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);

        throw new Error('nobody hears this');
      },
    });

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'light' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }, { mode: 'light' }]);
  });

  test('an event emitted on a closed channel is dropped', async () => {
    const { host, remote } = open();
    const received: unknown[] = [];

    remote.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);
      },
    });

    host.close({ reason: IPCCloseReasons.HOST_CLOSED });
    host.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([]);
  });
});

describe('IPCChannel authorize', () => {
  test('a command served by handle takes authorize from its contract entry: another remote gets 403', async () => {
    const { parent, child } = DirectIPCCarrier.pair();
    const host = new IPCChannel({
      remote: 'reports',
      carrier: parent,
      contract: GuardedContract,
      isValidating: true,
    });
    const remote = new IPCChannel({ remote: 'host', carrier: child });
    let calls = 0;

    opened.push(host, remote);
    host.handle({
      command: GuardedContract.commands.SECRET.command,
      handler: () => {
        calls += 1;

        return true;
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: GuardedContract.commands.SECRET.command }),
      statusCode: HTTP.ResultCodes.RS_4.Forbidden,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
    expect(calls).toBe(0);
  });
});
