import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCCommandBinding,
  type IIPCEventBinding,
  type IIPCHandlerSource,
  type IIPCServer,
  type IIPCTransport,
  IPCChannel,
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { TestCommands, TestContract, TestEvents } from './ipc.fixture.ts';
import { expectIPCError, flush, rejectionOf } from './ipc.helper.ts';

const THEME_CHANGED = TestContract.events.THEME_CHANGED;

const opened: IIPCChannel[] = [];

const servers: IIPCServer[] = [];

/** The open channels of `remote` the server holds. */
const channelsOf = (opts: { server: IIPCServer; remote: string }): IIPCChannel[] => {
  return opts.server.channels.filter((channel) => {
    return channel.remote === opts.remote;
  });
};

const remoteEnd = (opts: { transport: IIPCTransport }): IIPCChannel => {
  const channel = new IPCChannel({ remote: 'host', transport: opts.transport });

  opened.push(channel);

  return channel;
};

const makeServer = (opts: { events?: unknown[] } = {}): IIPCServer => {
  const command: IIPCCommandBinding = {
    command: TestCommands.GET_TOKEN,
    handler: ({ req }) => {
      const remote = req.from;

      return { token: remote };
    },
  };
  const event: IIPCEventBinding = {
    event: TestEvents.THEME_CHANGED,
    handler: ({ req }) => {
      const remote = req.from;
      const data = req.valid('data');
      opts.events?.push(remote, data);
    },
  };
  const source: IIPCHandlerSource = {
    commands: new Map([[command.command, command]]),
    events: new Map([[event.event, [event]]]),
  };
  const server = new IPCServer({ sources: [source], contract: TestContract });

  servers.push(server);

  return server;
};

afterEach(() => {
  for (const server of servers) {
    server.close();
  }

  for (const channel of opened) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  servers.length = 0;
  opened.length = 0;
});

describe('IPCServer', () => {
  test('connect serves the commands and events of every source', async () => {
    const events: unknown[] = [];
    const server = makeServer({ events });
    const { parent, child } = DirectIPCTransport.pair();
    const channel = server.connect({ remote: 'billing', transport: parent });
    const remote = remoteEnd({ transport: child });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    remote.emit({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(result).toEqual({ token: 'billing' });
    expect(events).toEqual(['billing', { mode: 'dark' }]);
    expect(channelsOf({ server, remote: 'billing' })).toEqual([channel]);
  });

  test('the parent side validates the args of served commands', async () => {
    const server = makeServer();
    const { parent, child } = DirectIPCTransport.pair();

    server.connect({ remote: 'billing', transport: parent });

    const remote = remoteEnd({ transport: child });
    const error = await rejectionOf({
      task: remote.invoke({ command: TestCommands.GET_TOKEN, args: {} }),
    });

    expect(error).toMatchObject({ statusCode: 422 });
  });

  test('a source added later is served by channels connected after it', async () => {
    const server = new IPCServer();
    const ping: IIPCCommandBinding = {
      command: TestCommands.PING,
      handler: () => {
        return true;
      },
    };

    servers.push(server);
    server.addSource({ source: { commands: new Map([[ping.command, ping]]), events: new Map() } });

    const { parent, child } = DirectIPCTransport.pair();

    server.connect({ remote: 'billing', transport: parent });

    const remote = remoteEnd({ transport: child });
    const result = await remote.invoke({ command: TestCommands.PING });

    expect(result).toBe(true);
  });

  test('a second connect of the same remote adds a channel and leaves the first connected', () => {
    const server = makeServer();
    const first = DirectIPCTransport.pair();
    const second = DirectIPCTransport.pair();
    const old = server.connect({ remote: 'billing', transport: first.parent });
    const fresh = server.connect({ remote: 'billing', transport: second.parent });

    expect(old.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(fresh.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(server.channels).toEqual([old, fresh]);
  });

  test('a channel whose remote end closes leaves the server, with TARGET_CLOSED', () => {
    const server = makeServer();
    const { parent, child } = DirectIPCTransport.pair();
    const channel = server.connect({ remote: 'billing', transport: parent });
    const remote = remoteEnd({ transport: child });

    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });

    expect(channel.status).toBe(IPCChannelStatuses.CLOSED);
    expect(channel.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
    expect(server.channels).toEqual([]);
    expect(channelsOf({ server, remote: 'billing' })).toEqual([]);
  });

  test('broadcast reaches every open channel', async () => {
    const server = makeServer();
    const billing = DirectIPCTransport.pair();
    const crm = DirectIPCTransport.pair();
    const received: unknown[] = [];

    server.connect({ remote: 'billing', transport: billing.parent });
    server.connect({ remote: 'crm', transport: crm.parent });

    for (const transport of [billing.child, crm.child]) {
      remoteEnd({ transport }).listen({
        event: THEME_CHANGED.event,
        handler: ({ req }) => {
          const data = req.valid('data');
          received.push(data);
        },
      });
    }

    server.broadcast({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }, { mode: 'dark' }]);
  });

  test('disconnect closes one channel; close closes all with HOST_CLOSED', () => {
    const server = makeServer();
    const billing = server.connect({
      remote: 'billing',
      transport: DirectIPCTransport.pair().parent,
    });
    const crm = server.connect({ remote: 'crm', transport: DirectIPCTransport.pair().parent });
    const hr = server.connect({ remote: 'hr', transport: DirectIPCTransport.pair().parent });

    server.disconnect({ remote: 'hr' });

    expect(hr.reason).toBe(IPCCloseReasons.HOST_CLOSED);
    expect(server.channels).toEqual([billing, crm]);

    server.close();

    expect([billing.status, crm.status]).toEqual([
      IPCChannelStatuses.CLOSED,
      IPCChannelStatuses.CLOSED,
    ]);
    expect([billing.reason, crm.reason]).toEqual([
      IPCCloseReasons.HOST_CLOSED,
      IPCCloseReasons.HOST_CLOSED,
    ]);
    expect(server.channels).toEqual([]);
  });

  test('two mounts of one remote both answer; closing one leaves the other connected', async () => {
    const server = makeServer();
    const first = DirectIPCTransport.pair();
    const second = DirectIPCTransport.pair();
    const firstChannel = server.connect({ remote: 'shop', transport: first.parent });
    const secondChannel = server.connect({ remote: 'shop', transport: second.parent });
    const firstRemote = remoteEnd({ transport: first.child });
    const secondRemote = remoteEnd({ transport: second.child });
    const received: unknown[] = [];

    for (const remote of [firstRemote, secondRemote]) {
      remote.listen({
        event: THEME_CHANGED.event,
        handler: ({ req }) => {
          const data = req.valid('data');
          received.push(data);
        },
      });
    }

    const answers = await Promise.all([
      firstRemote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } }),
      secondRemote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } }),
    ]);

    server.broadcast({ configs: THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(answers).toEqual([{ token: 'shop' }, { token: 'shop' }]);
    expect(received).toEqual([{ mode: 'dark' }, { mode: 'dark' }]);
    expect(server.channels).toEqual([firstChannel, secondChannel]);

    server.disconnect({ remote: 'shop', channel: firstChannel });

    const after = await secondRemote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(firstChannel.status).toBe(IPCChannelStatuses.CLOSED);
    expect(firstRemote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(secondChannel.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(secondRemote.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(after).toEqual({ token: 'shop' });
    expect(server.channels).toEqual([secondChannel]);
  });

  test('disconnect with a channel of another remote closes nothing', () => {
    const server = makeServer();
    const billing = server.connect({
      remote: 'billing',
      transport: DirectIPCTransport.pair().parent,
    });
    const crm = server.connect({ remote: 'crm', transport: DirectIPCTransport.pair().parent });

    server.disconnect({ remote: 'billing', channel: crm });

    expect(crm.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(billing.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(server.channels).toEqual([billing, crm]);
  });

  test('connect over a closed transport gives a CLOSED channel the server does not hold; invoke rejects with 503', async () => {
    const server = makeServer();
    const { parent } = DirectIPCTransport.pair();

    parent.close();

    const channel = server.connect({ remote: 'billing', transport: parent });

    await flush();

    expect(channel.status).toBe(IPCChannelStatuses.CLOSED);
    expect(channel.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
    expect(server.channels).toEqual([]);
    await expectIPCError({
      task: channel.invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('two sources binding the same command throw 500 ipc.command_duplicate', () => {
    const ping: IIPCCommandBinding = {
      command: TestCommands.PING,
      handler: () => {
        return true;
      },
    };
    const source: IIPCHandlerSource = {
      commands: new Map([[ping.command, ping]]),
      events: new Map(),
    };
    const server = new IPCServer({ sources: [source] });

    servers.push(server);

    const thrownBy = (opts: { run: () => void }): unknown => {
      try {
        opts.run();
      } catch (error) {
        return error;
      }

      return undefined;
    };

    const added = thrownBy({
      run: () => {
        server.addSource({ source });
      },
    });
    const built = thrownBy({
      run: () => {
        servers.push(new IPCServer({ sources: [source, source] }));
      },
    });

    expect(added).toMatchObject({ statusCode: 500, normalized: { code: 'ipc.command_duplicate' } });
    expect(built).toMatchObject({ statusCode: 500, normalized: { code: 'ipc.command_duplicate' } });
  });
});

describe('IPCServer onError', () => {
  test('the server hands onError to its channels: a failed command is answered 500 and reported', async () => {
    const errors: unknown[] = [];
    const fail: IIPCCommandBinding = {
      command: TestCommands.PING,
      handler: () => {
        throw new Error('broken');
      },
    };
    const server = new IPCServer({
      sources: [{ commands: new Map([[fail.command, fail]]), events: new Map() }],
      onError: ({ remote, command }) => {
        errors.push(remote, command);
      },
    });
    const { parent, child } = DirectIPCTransport.pair();

    servers.push(server);
    server.connect({ remote: 'billing', transport: parent });

    await expectIPCError({
      task: remoteEnd({ transport: child }).invoke({ command: TestCommands.PING }),
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      code: IPCErrorCodes.HANDLER_FAILED,
    });
    expect(errors).toEqual(['billing', TestCommands.PING]);
  });
});

describe('IPCServer closes the child end', () => {
  const pendingOnChild = (): {
    server: IIPCServer;
    channel: IIPCChannel;
    remote: IIPCChannel;
    task: Promise<unknown>;
  } => {
    const server = makeServer();
    const { parent, child } = DirectIPCTransport.pair();
    const channel = server.connect({ remote: 'billing', transport: parent });
    const remote = remoteEnd({ transport: child });
    const task = remote.invoke({ command: TestCommands.NEVER });

    return { server, channel, remote, task };
  };

  test('after disconnect the child is CLOSED and its waiting call rejects with 503', async () => {
    const { server, remote, task } = pendingOnChild();

    server.disconnect({ remote: 'billing' });

    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(remote.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
    await expectIPCError({
      task,
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('a second connect of the same remote leaves the first child connected (C9)', async () => {
    const { server, channel, remote, task } = pendingOnChild();
    const settled = rejectionOf({ task });

    server.connect({ remote: 'billing', transport: DirectIPCTransport.pair().parent });

    expect(remote.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(channel.status).toBe(IPCChannelStatuses.CONNECTED);

    server.disconnect({ remote: 'billing', channel });

    const error = await settled;

    expect(error).toMatchObject({ normalized: { code: IPCErrorCodes.CHANNEL_CLOSED } });
  });

  test('after server.close the child is CLOSED and its waiting call rejects with 503', async () => {
    const { server, remote, task } = pendingOnChild();

    server.close();

    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    await expectIPCError({
      task,
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('closing either end twice, or both ends, is safe', async () => {
    const { channel, remote, task } = pendingOnChild();
    const settled = rejectionOf({ task });

    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });
    remote.close({ reason: IPCCloseReasons.HOST_CLOSED });
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });

    expect(channel.status).toBe(IPCChannelStatuses.CLOSED);
    expect(channel.reason).toBe(IPCCloseReasons.TARGET_CLOSED);
    const result = await settled;
    expect(result).toMatchObject({ normalized: { code: IPCErrorCodes.CHANNEL_CLOSED } });
  });
});
