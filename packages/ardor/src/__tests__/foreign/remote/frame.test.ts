import { DurationUnits } from '@venizia/ignis-helpers/common';
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { IPCChannel } from '../../../foreign/ipc/channel/channel.ts';
import {
  IPCChannelStatuses,
  IPCContract,
  IPCPortMessageTypes,
} from '../../../foreign/ipc/index.ts';
import { PortIPCTransport } from '../../../foreign/ipc/transports/port.transport.ts';
import { ForeignCommands, ForeignFrame } from '../../../foreign/remote/index.ts';
import { ForeignTunnel } from '../../../foreign/remote/tunnel/index.ts';
import { IPCTunnelNames } from '../../../foreign/tunnel/index.ts';
import { ForeignFrameMessageTypes } from '../../../foreign/wire/index.ts';
import { rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const original = Object.getOwnPropertyDescriptor(globalThis, 'parent');

afterEach(() => {
  if (original) {
    Object.defineProperty(globalThis, 'parent', original);
  }
});

const posted: unknown[] = [];

const fakeParent = {
  postMessage: (data: unknown) => {
    return posted.push(data);
  },
};

const deliver = (opts: { data: unknown; source: unknown; ports?: MessagePort[] }): void => {
  const event = new MessageEvent('message', { data: opts.data });

  Object.defineProperty(event, 'source', { value: opts.source });
  Object.defineProperty(event, 'ports', { value: opts.ports ?? [] });
  globalThis.dispatchEvent(event);
};

const framed = (): void => {
  posted.length = 0;
  Object.defineProperty(globalThis, 'parent', { value: fakeParent, configurable: true });
};

describe('ForeignFrame.connect', () => {
  test('rejects when the page is not inside a frame', async () => {
    Object.defineProperty(globalThis, 'parent', { value: globalThis.window, configurable: true });

    const result = await rejectionOf({ task: ForeignFrame.connect() });
    expect(result).toMatchObject({
      normalized: { code: 'foreign.frame_unreachable' },
    });
  });

  test('says CONNECT with its contract and answers a channel on the port it gets', async () => {
    framed();

    const contract = IPCContract.define({
      contract: { version: '3', description: 'the page contract', commands: {}, events: {} },
    });
    const connecting = ForeignFrame.connect({ contract });
    const pair = new MessageChannel();

    expect(posted).toEqual([
      { type: ForeignFrameMessageTypes.CONNECT, contract: IPCContract.describe({ contract }) },
    ]);

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [pair.port2],
    });

    const channel = await connecting;

    expect(channel.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(channel.remote).toBe('host');
    channel.close({ reason: 'HOST_CLOSED' });
  });

  test('a page given tunnel answers a tunnel offer on its channel; without it the offer is unknown', async () => {
    const offerOn = async (opts: { isServing: boolean }) => {
      framed();

      const contract = IPCContract.define({
        contract: { version: '3', description: 'the page contract', commands: {}, events: {} },
      });
      const connecting = ForeignFrame.connect({
        contract,
        tunnel: opts.isServing ? ForeignTunnel.serve() : undefined,
      });
      const wire = new MessageChannel();

      deliver({
        data: { type: ForeignFrameMessageTypes.CONNECTED, name: 'inventory' },
        source: fakeParent,
        ports: [wire.port2],
      });

      const channel = await connecting;
      const shell = new IPCChannel({
        remote: 'inventory',
        transport: new PortIPCTransport({ port: wire.port1 }),
      });
      const carried = new MessageChannel();
      const offer = rejectionOf({
        task: shell.invoke({
          command: IPCTunnelNames.OFFER,
          args: {
            from: 'shop',
            to: 'inventory',
            scope: ['inventory.read'],
            ticket: 't',
            port: carried.port2,
            timeout: { value: 1, unit: DurationUnits.SECOND },
          },
          transfer: [carried.port2],
        }),
      });
      const outcome = await offer;

      shell.close({ reason: 'HOST_CLOSED' });
      channel.close({ reason: 'HOST_CLOSED' });
      carried.port1.close();

      return outcome;
    };

    const result8 = await offerOn({ isServing: true });
    expect(result8).toBeUndefined();
    const result9 = await offerOn({ isServing: false });
    expect(result9).toMatchObject({
      statusCode: 501,
      normalized: { code: 'ipc.command_unknown' },
    });
  });

  test('stops the tunnel serving when its channel closes', async () => {
    framed();

    const stops: string[] = [];
    const contract = IPCContract.define({
      contract: { version: '3', description: 'the page contract', commands: {}, events: {} },
    });
    const connecting = ForeignFrame.connect({
      contract,
      tunnel: () => {
        return () => {
          stops.push('stopped');
        };
      },
    });
    const wire = new MessageChannel();

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [wire.port2],
    });

    const channel = await connecting;

    expect(stops).toEqual([]);
    channel.close({ reason: 'HOST_CLOSED' });
    await Bun.sleep(10);
    expect(stops).toEqual(['stopped']);
  });

  test('a page without a contract says CONNECT with none', async () => {
    framed();

    const connecting = ForeignFrame.connect();

    expect(posted).toEqual([{ type: ForeignFrameMessageTypes.CONNECT, contract: undefined }]);
    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECT_ERROR, message: 'refused' },
      source: fakeParent,
    });

    await rejectionOf({ task: connecting });
  });

  test('rejects with 422 when the host refuses the contract as invalid', async () => {
    framed();

    const connecting = ForeignFrame.connect();

    deliver({
      data: {
        type: ForeignFrameMessageTypes.CONNECT_ERROR,
        code: 'ipc.invalid',
        message: 'wrong shape',
      },
      source: fakeParent,
    });

    const result6 = await rejectionOf({ task: connecting });
    expect(result6).toMatchObject({
      statusCode: 422,
      normalized: { code: 'ipc.invalid' },
    });
  });

  test('a contract that cannot be described rejects before it says CONNECT or starts a timer', async () => {
    framed();

    const blank = { version: '1', description: ' ', commands: {}, events: {} };

    const result7 = await rejectionOf({ task: ForeignFrame.connect({ contract: blank }) });
    expect(result7).toMatchObject({
      statusCode: 422,
    });
    expect(posted).toEqual([]);
  });

  test('ignores a message that does not come from the parent', async () => {
    framed();

    const connecting = ForeignFrame.connect();
    const pair = new MessageChannel();

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: {},
      ports: [pair.port2],
    });

    const state = await Promise.race([
      connecting.then(() => {
        return 'settled';
      }),
      Bun.sleep(10).then(() => {
        return 'pending';
      }),
    ]);

    expect(state).toBe('pending');

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [pair.port2],
    });
    await connecting;
  });

  test('rejects with 409 when the host refuses the contract version', async () => {
    framed();

    const connecting = ForeignFrame.connect();

    deliver({
      data: {
        type: ForeignFrameMessageTypes.CONNECT_ERROR,
        code: 'foreign.contract_mismatch',
        message: 'wrong contract',
      },
      source: fakeParent,
    });

    const result2 = await rejectionOf({ task: connecting });
    expect(result2).toMatchObject({
      statusCode: 409,
      normalized: { code: 'foreign.contract_mismatch' },
    });
  });

  test('answers the leave check of the host when canLeave is given', async () => {
    framed();

    const connecting = ForeignFrame.connect({
      canLeave: () => {
        return false;
      },
    });
    const pair = new MessageChannel();

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [pair.port2],
    });

    const channel = await connecting;
    const host = new IPCChannel({
      remote: 'frame',
      transport: new PortIPCTransport({ port: pair.port1 }),
    });

    const answer = await host.invoke({ command: ForeignCommands.CHECK_LEAVE });

    expect(answer).toEqual({ isAllowed: false });
    channel.close({ reason: 'HOST_CLOSED' });
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('a bad rateLimit or timeout throws before anything is sent', () => {
    framed();

    const badLimit = {
      use: true,
      limit: 0,
      window: { value: 1, unit: DurationUnits.SECOND },
    } as const;

    expect(() => {
      return ForeignFrame.connect({ rateLimit: badLimit });
    }).toThrow('rate limit');
    expect(() => {
      return ForeignFrame.connect({ timeout: { value: 0, unit: DurationUnits.SECOND } });
    }).toThrow('above zero');
    expect(posted).toEqual([]);
  });

  test('answers a PING of the host with a PONG by itself, and ignores a PONG', async () => {
    framed();

    const connecting = ForeignFrame.connect();
    const pair = new MessageChannel();

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [pair.port2],
    });

    const channel = await connecting;
    const seen: unknown[] = [];

    pair.port1.onmessage = (event: MessageEvent) => {
      seen.push(event.data);
    };

    pair.port1.postMessage({ type: IPCPortMessageTypes.PING });
    pair.port1.postMessage({ type: IPCPortMessageTypes.PONG });
    await Bun.sleep(20);

    expect(seen).toEqual([{ type: IPCPortMessageTypes.PONG }]);
    channel.close({ reason: 'HOST_CLOSED' });
  });

  test('a transport answers a PING only when it is told to', async () => {
    const answers = async (isAnsweringPing: boolean): Promise<unknown[]> => {
      const pair = new MessageChannel();
      const transport = new PortIPCTransport({ port: pair.port2, isAnsweringPing });
      const seen: unknown[] = [];

      pair.port1.onmessage = (event: MessageEvent) => {
        seen.push(event.data);
      };

      pair.port1.postMessage({ type: IPCPortMessageTypes.PING });
      await Bun.sleep(20);
      transport.close();

      return seen;
    };

    const result4 = await answers(true);
    expect(result4).toEqual([{ type: IPCPortMessageTypes.PONG }]);
    const result5 = await answers(false);
    expect(result5).toEqual([]);
  });

  test('closes the port when something throws after CONNECTED', async () => {
    framed();

    const closed = mock(() => {});
    const brokenPort = Object.freeze({ close: closed });
    const rejected = rejectionOf({ task: ForeignFrame.connect() });

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [brokenPort as unknown as MessagePort],
    });
    await rejected;

    expect(closed).toHaveBeenCalledTimes(1);
  });

  test('whatever throws after CONNECTED rejects the promise', async () => {
    framed();

    const connecting = ForeignFrame.connect();
    const rejected = rejectionOf({ task: connecting });
    const brokenPort = Object.freeze({ close: () => {} });

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [brokenPort as unknown as MessagePort],
    });

    const result3 = await Promise.race([
      rejected,
      Bun.sleep(200).then(() => {
        return 'hangs';
      }),
    ]);
    expect(result3).not.toBe('hangs');
  });

  test('rateLimit and onError of connect apply to the channel', async () => {
    framed();

    const failures: unknown[] = [];
    const connecting = ForeignFrame.connect({
      canLeave: () => {
        throw new Error('form crashed');
      },
      rateLimit: { use: true, limit: 1, window: { value: 10, unit: DurationUnits.SECOND } },
      onError: ({ error }) => {
        failures.push(error);
      },
    });
    const pair = new MessageChannel();

    deliver({
      data: { type: ForeignFrameMessageTypes.CONNECTED },
      source: fakeParent,
      ports: [pair.port2],
    });

    const channel = await connecting;
    const host = new IPCChannel({
      remote: 'frame',
      transport: new PortIPCTransport({ port: pair.port1 }),
    });

    await rejectionOf({ task: host.invoke({ command: ForeignCommands.CHECK_LEAVE }) });
    const limited = await rejectionOf({
      task: host.invoke({ command: ForeignCommands.CHECK_LEAVE }),
    });

    expect(failures).toHaveLength(1);
    expect(limited).toMatchObject({ normalized: { code: 'ipc.rate_limited' } });
    channel.close({ reason: 'HOST_CLOSED' });
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('refuses a connect timeout of zero or less', () => {
    framed();
    expect(() => {
      return ForeignFrame.connect({ connectTimeout: { value: 0, unit: DurationUnits.SECOND } });
    }).toThrow();
  });

  test('waits as long as connectTimeout says, and says 504 after it', async () => {
    framed();

    const started = performance.now();
    const result = await rejectionOf({
      task: ForeignFrame.connect({
        connectTimeout: { value: 30, unit: DurationUnits.MILLISECOND },
      }),
    });

    expect(performance.now() - started).toBeLessThan(2000);
    expect(result).toMatchObject({
      statusCode: 504,
      normalized: { code: 'foreign.frame_unreachable' },
    });
  });
});
