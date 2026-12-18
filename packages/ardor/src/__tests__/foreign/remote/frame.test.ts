import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import { ForeignFrame } from '../../../foreign/remote/index.ts';
import { IPCChannelStatuses } from '../../../foreign/ipc/index.ts';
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

  test('says CONNECT with its contract version and answers a channel on the port it gets', async () => {
    framed();

    const connecting = ForeignFrame.connect({ contractVersion: '3' });
    const pair = new MessageChannel();

    expect(posted).toEqual([{ type: ForeignFrameMessageTypes.CONNECT, contractVersion: '3' }]);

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

    const connecting = ForeignFrame.connect({ contractVersion: '1' });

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
});
