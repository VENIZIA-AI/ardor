import { afterEach, describe, expect, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';

import {
  DirectIPCCarrier,
  IPCChannel,
  IPCChannelSides,
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCServer,
  type IIPCCommandBinding,
  type IIPCEventBinding,
  type IIPCHandlerSource,
} from '../../ipc';
import { TestCommands, TestContract, TestEvents } from './ipc.fixture';
import { expectIPCError, flush, rejectionOf } from './ipc.helper';

const opened: IPCChannel[] = [];
const servers: IPCServer[] = [];

const remoteEnd = (opts: { carrier: DirectIPCCarrier }): IPCChannel => {
  const channel = new IPCChannel({
    remote: 'host',
    side: IPCChannelSides.CHILD,
    carrier: opts.carrier,
  });

  opened.push(channel);

  return channel;
};

const makeServer = (opts: { events?: unknown[] } = {}): IPCServer => {
  const command: IIPCCommandBinding = {
    command: TestCommands.GET_TOKEN,
    handler: ({ remote }) => {
      return { token: remote };
    },
  };
  const event: IIPCEventBinding = {
    event: TestEvents.THEME_CHANGED,
    handler: ({ remote, data }) => {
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
    const { parent, child } = DirectIPCCarrier.pair();
    const channel = server.connect({ remote: 'billing', carrier: parent });
    const remote = remoteEnd({ carrier: child });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    remote.emit({ event: TestEvents.THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(result).toEqual({ token: 'billing' });
    expect(events).toEqual(['billing', { mode: 'dark' }]);
    expect(channel.side).toBe(IPCChannelSides.PARENT);
    expect(server.channel({ remote: 'billing' })).toBe(channel);
  });

  test('the parent side validates the args of served commands', async () => {
    const server = makeServer();
    const { parent, child } = DirectIPCCarrier.pair();

    server.connect({ remote: 'billing', carrier: parent });

    const remote = remoteEnd({ carrier: child });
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

    const { parent, child } = DirectIPCCarrier.pair();

    server.connect({ remote: 'billing', carrier: parent });

    const remote = remoteEnd({ carrier: child });
    const result = await remote.invoke({ command: TestCommands.PING });

    expect(result).toBe(true);
  });

  test('connecting the same remote with replace closes the old channel with REPLACED', () => {
    const server = makeServer();
    const first = DirectIPCCarrier.pair();
    const second = DirectIPCCarrier.pair();
    const old = server.connect({ remote: 'billing', carrier: first.parent });
    const fresh = server.connect({ remote: 'billing', carrier: second.parent, replace: true });

    expect(old.status).toBe(IPCChannelStatuses.CLOSED);
    expect(old.reason).toBe(IPCCloseReasons.REPLACED);
    expect(fresh.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(server.channels).toEqual([fresh]);
  });

  test('broadcast reaches every open channel', async () => {
    const server = makeServer();
    const billing = DirectIPCCarrier.pair();
    const crm = DirectIPCCarrier.pair();
    const received: unknown[] = [];

    server.connect({ remote: 'billing', carrier: billing.parent });
    server.connect({ remote: 'crm', carrier: crm.parent });

    for (const carrier of [billing.child, crm.child]) {
      remoteEnd({ carrier }).listen({
        event: TestEvents.THEME_CHANGED,
        handler: ({ data }) => {
          received.push(data);
        },
      });
    }

    server.broadcast({ event: TestEvents.THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual([{ mode: 'dark' }, { mode: 'dark' }]);
  });

  test('disconnect closes one channel; close closes all with HOST_CLOSED', () => {
    const server = makeServer();
    const billing = server.connect({ remote: 'billing', carrier: DirectIPCCarrier.pair().parent });
    const crm = server.connect({ remote: 'crm', carrier: DirectIPCCarrier.pair().parent });
    const hr = server.connect({ remote: 'hr', carrier: DirectIPCCarrier.pair().parent });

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
    const first = DirectIPCCarrier.pair();
    const second = DirectIPCCarrier.pair();
    const firstChannel = server.connect({ remote: 'shop', carrier: first.parent });
    const secondChannel = server.connect({ remote: 'shop', carrier: second.parent });
    const firstRemote = remoteEnd({ carrier: first.child });
    const secondRemote = remoteEnd({ carrier: second.child });
    const received: unknown[] = [];

    for (const remote of [firstRemote, secondRemote]) {
      remote.listen({
        event: TestEvents.THEME_CHANGED,
        handler: ({ data }) => {
          received.push(data);
        },
      });
    }

    const answers = await Promise.all([
      firstRemote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } }),
      secondRemote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'read' } }),
    ]);

    server.broadcast({ event: TestEvents.THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(answers).toEqual([{ token: 'shop' }, { token: 'shop' }]);
    expect(received).toEqual([{ mode: 'dark' }, { mode: 'dark' }]);
    expect(server.channels).toEqual([firstChannel, secondChannel]);
    expect(server.channel({ remote: 'shop' })).toBe(secondChannel);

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

describe('IPCServer closes the child end', () => {
  const pendingOnChild = (): {
    server: IPCServer;
    channel: IPCChannel;
    remote: IPCChannel;
    task: Promise<unknown>;
  } => {
    const server = makeServer();
    const { parent, child } = DirectIPCCarrier.pair();
    const channel = server.connect({ remote: 'billing', carrier: parent });
    const remote = remoteEnd({ carrier: child });
    const task = remote.invoke({ command: TestCommands.NEVER });

    return { server, channel, remote, task };
  };

  test('after disconnect the child is CLOSED and its waiting call rejects with 503', async () => {
    const { server, remote, task } = pendingOnChild();

    server.disconnect({ remote: 'billing' });

    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    expect(remote.reason).toBe(IPCCloseReasons.HOST_CLOSED);
    await expectIPCError({
      task,
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('after REPLACED the old child is CLOSED and its waiting call rejects with 503', async () => {
    const { server, remote, task } = pendingOnChild();

    server.connect({ remote: 'billing', carrier: DirectIPCCarrier.pair().parent, replace: true });

    expect(remote.status).toBe(IPCChannelStatuses.CLOSED);
    await expectIPCError({
      task,
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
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
    expect(channel.reason).toBe(IPCCloseReasons.HOST_CLOSED);
    const result = await settled;
    expect(result).toMatchObject({ normalized: { code: IPCErrorCodes.CHANNEL_CLOSED } });
  });
});
