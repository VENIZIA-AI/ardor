import { afterEach, describe, expect, test } from 'bun:test';

import { DurationUnits, HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers/core';

import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCErrorContext,
  IPCChannel,
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCErrorFactory,
  IPCMessageTypes,
} from '../../../foreign/ipc/index.ts';
import {
  GuardedContract,
  isTokenArgs,
  LooseThemeChanged,
  TestCommands,
  TestContract,
} from './ipc.fixture.ts';
import {
  expectIPCError,
  flush,
  RecordingLogger,
  rejectionOf,
  TestIPCTransport,
} from './ipc.helper.ts';

const opened: IIPCChannel[] = [];

describe('IPCChannel timeouts', () => {
  test('a timeout that is zero, negative, not a number or above the timer limit is refused', async () => {
    const { parent } = DirectIPCTransport.pair();
    const bad: IDuration[] = [
      { value: 0, unit: DurationUnits.SECOND },
      { value: -1, unit: DurationUnits.SECOND },
      { value: Number.NaN, unit: DurationUnits.SECOND },
      { value: 30, unit: DurationUnits.DAY },
    ];

    for (const timeout of bad) {
      expect(() => {
        return new IPCChannel({ remote: 'x', transport: parent, timeout });
      }).toThrow('timeout');
    }

    const channel = new IPCChannel({ remote: 'x', transport: parent });
    opened.push(channel);

    const failure = await rejectionOf({
      task: channel.invoke({ command: 'any', timeout: { value: -1, unit: DurationUnits.SECOND } }),
    });
    expect(String(failure)).toContain('timeout');
  });
});

const THEME_CHANGED = TestContract.events.THEME_CHANGED;

/** The host validates, the remote validates nothing; `errors` collects what the host's `onError` hears. */
const open = (
  opts: { errors?: IIPCErrorContext[] } = {},
): { host: IIPCChannel; remote: IIPCChannel } => {
  const { parent, child } = DirectIPCTransport.pair();
  const host = new IPCChannel({
    remote: 'billing',
    transport: parent,
    contract: TestContract,
    isValidating: true,
    onError: (context) => {
      opts.errors?.push(context);
    },
  });
  const remote = new IPCChannel({
    remote: 'host',
    transport: child,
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

/** Points the IGNIS logger at a recorder until the test ends. */
const recordLogs = (): RecordingLogger => {
  const logger = new RecordingLogger();

  LoggerFactory.use({
    provider: {
      get: () => {
        return logger;
      },
    },
  });

  return logger;
};

afterEach(() => {
  for (const channel of opened) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  opened.length = 0;
  LoggerFactory.reset();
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

  test('an onError that throws on a command is called once and logged once; the caller still gets 500', async () => {
    const logger = recordLogs();
    const { parent, child } = DirectIPCTransport.pair();
    let calls = 0;
    const host: IIPCChannel = new IPCChannel({
      remote: 'billing',
      transport: parent,
      onError: () => {
        calls += 1;

        throw new Error('onError broke');
      },
    });
    const remote: IIPCChannel = new IPCChannel({ remote: 'host', transport: child });

    opened.push(host, remote);
    host.handle({
      command: TestCommands.PING,
      handler: () => {
        throw new Error('handler broke');
      },
    });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      code: IPCErrorCodes.HANDLER_FAILED,
    });
    await flush();

    expect(calls).toBe(1);
    expect(logger.lines).toHaveLength(1);
  });

  test('an IPC error a handler throws crosses as it is and is not reported', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });

    host.handle({
      command: TestCommands.PING,
      handler: () => {
        throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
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

  test('the host does not validate the result of a command it invoked', async () => {
    const { host, remote } = open();

    remote.handle({
      command: TestCommands.GET_TOKEN,
      handler: () => {
        return { token: 42 };
      },
    });

    const result = await host.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } });

    expect(result).toEqual({ token: 42 });
  });

  test('a handler bound without a contract entry validates nothing', async () => {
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
      statusCode: IPCErrorFactory.CLIENT_CLOSED_REQUEST,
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
      statusCode: IPCErrorFactory.CLIENT_CLOSED_REQUEST,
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

  test('the other end closes with TARGET_CLOSED when this end closes', () => {
    const { host, remote } = open();

    host.close({ reason: IPCCloseReasons.HOST_CLOSED });

    expect(host.reason).toBe(IPCCloseReasons.HOST_CLOSED);
    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(remote.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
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

describe('IPCChannel close of a busy or closed end', () => {
  test('a handler that fails because close aborted it is not reported', async () => {
    const errors: IIPCErrorContext[] = [];
    const { host, remote } = open({ errors });

    host.handle({
      command: TestCommands.NEVER,
      handler: ({ signal }) => {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('stopped by close'));
          });
        });
      },
    });

    const task = rejectionOf({ task: remote.invoke({ command: TestCommands.NEVER }) });

    await flush();
    host.close({ reason: IPCCloseReasons.HOST_CLOSED });
    await task;
    await flush();

    expect(errors).toEqual([]);
  });

  test('a channel over a closed transport is CLOSED at once and invoke rejects with 503', async () => {
    const { parent } = DirectIPCTransport.pair();

    parent.close();

    const channel: IIPCChannel = new IPCChannel({ remote: 'billing', transport: parent });

    opened.push(channel);

    expect(channel.status).toBe(IPCChannelStatuses.CLOSED);
    expect(channel.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
    await expectIPCError({
      task: channel.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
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

  test('an event handler that throws with no onError is logged, naming the remote and the event but not the data', async () => {
    const logger = recordLogs();
    const { parent, child } = DirectIPCTransport.pair();
    const host: IIPCChannel = new IPCChannel({ remote: 'billing', transport: parent });
    const remote: IIPCChannel = new IPCChannel({ remote: 'host', transport: child });
    const received: unknown[] = [];

    opened.push(host, remote);
    host.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);

        throw new Error('handler broke');
      },
    });

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'secret-dark' } });
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'secret-light' } });
    await flush();

    const text = JSON.stringify(
      logger.lines.map((line) => {
        return [line.message, ...line.args.slice(0, 3)];
      }),
    );

    expect(received).toEqual([{ mode: 'secret-dark' }, { mode: 'secret-light' }]);
    expect(logger.lines).toHaveLength(2);
    expect(logger.lines[0]?.level).toBe(LogLevels.ERROR);
    expect(text).toContain('billing');
    expect(text).toContain(THEME_CHANGED.event);
    expect(text).not.toContain('secret');
  });

  test('an onError that throws on an event is logged once and breaks nothing', async () => {
    const logger = recordLogs();
    const { parent, child } = DirectIPCTransport.pair();
    let calls = 0;
    const host: IIPCChannel = new IPCChannel({
      remote: 'billing',
      transport: parent,
      onError: () => {
        calls += 1;

        throw new Error('onError broke');
      },
    });
    const remote: IIPCChannel = new IPCChannel({ remote: 'host', transport: child });
    const received: unknown[] = [];

    opened.push(host, remote);
    host.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);

        if (received.length === 1) {
          throw new Error('handler broke');
        }
      },
    });

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();
    remote.emit({ configs: THEME_CHANGED, data: { mode: 'light' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }, { mode: 'light' }]);
    expect(calls).toBe(1);
    expect(logger.lines).toHaveLength(1);
    expect(host.status).toBe(IPCChannelStatuses.CONNECTED);
  });

  test('a new channel never reuses the id of a call of an old one', async () => {
    const first = new TestIPCTransport();
    const second = new TestIPCTransport();
    const old: IIPCChannel = new IPCChannel({ remote: 'frame', transport: first });
    const fresh: IIPCChannel = new IPCChannel({ remote: 'frame', transport: second });
    const timeout: IDuration = { value: 50, unit: DurationUnits.MILLISECOND };

    const calls = [
      rejectionOf({ task: old.invoke({ command: 'ping', timeout }) }),
      rejectionOf({ task: fresh.invoke({ command: 'ping', timeout }) }),
    ];

    await Promise.all(calls);

    const [oldId, freshId] = [first.sent[0], second.sent[0]].map((message) => {
      return message?.type === IPCMessageTypes.INVOKE ? message.id : undefined;
    });

    expect(oldId).toBeDefined();
    expect(freshId).toBeDefined();
    expect(oldId).not.toBe(freshId);
  });

  test('no event queued before close is dispatched after it', async () => {
    const transport = new TestIPCTransport();
    const channel: IIPCChannel = new IPCChannel({ remote: 'billing', transport });
    const received: unknown[] = [];

    channel.listen({
      event: THEME_CHANGED.event,
      handler: ({ data }) => {
        received.push(data);
      },
    });

    transport.push({
      message: { type: IPCMessageTypes.EMIT, event: THEME_CHANGED.event, data: { mode: 'dark' } },
    });
    transport.push({
      message: { type: IPCMessageTypes.EMIT, event: THEME_CHANGED.event, data: { mode: 'light' } },
    });
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
    await flush();

    expect(received).toEqual([]);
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
    const { parent, child } = DirectIPCTransport.pair();
    const host = new IPCChannel({
      remote: 'reports',
      transport: parent,
      contract: GuardedContract,
      isValidating: true,
    });
    const remote = new IPCChannel({ remote: 'host', transport: child });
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
