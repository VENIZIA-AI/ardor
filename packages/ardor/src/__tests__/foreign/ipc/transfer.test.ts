import { afterEach, describe, expect, test } from 'bun:test';
import {
  IPCChannel,
  IPCCloseReasons,
  IPCMessageTypes,
  IPCTransfer,
} from '../../../foreign/ipc/index.ts';
import { PortIPCTransport } from '../../../foreign/ipc/transports/port.transport.ts';
import { flush, TestIPCTransport } from './ipc.helper.ts';

const channels: IPCChannel[] = [];

afterEach(() => {
  for (const channel of channels) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  channels.length = 0;
});

const heard = (port: MessagePort): Promise<unknown> => {
  return new Promise((resolve) => {
    port.onmessage = (event: MessageEvent) => {
      resolve(event.data);
    };
  });
};

describe('transfer', () => {
  test('a port transport moves a port named in transfer, so the other end can use it', async () => {
    const wire = new MessageChannel();
    const sender = new PortIPCTransport({ port: wire.port1 });
    const receiver = new PortIPCTransport({ port: wire.port2 });
    const carried = new MessageChannel();
    const arrived = new Promise<unknown>((resolve) => {
      receiver.subscribe({
        handler: ({ message }) => {
          resolve(message);
        },
      });
    });

    sender.send({
      message: { type: IPCMessageTypes.RESULT, id: '1', result: { port: carried.port1 } },
      transfer: [carried.port1],
    });

    const message = await arrived;
    const port: unknown = Object(Object(message).result).port;
    const answered = heard(carried.port2);

    if (!(port instanceof Object) || typeof Reflect.get(port, 'postMessage') !== 'function') {
      throw new Error('no port arrived');
    }

    Reflect.apply(Reflect.get(port, 'postMessage'), port, ['over the moved port']);
    const result2 = await answered;
    expect(result2).toBe('over the moved port');
    sender.close();
    receiver.close();
  });

  test('invoke passes its transfer list to the transport and to nothing else', async () => {
    const transport = new TestIPCTransport();
    const channel = new IPCChannel({ remote: 'a', transport });
    const { port1 } = new MessageChannel();

    channels.push(channel);
    const calls = [
      channel.invoke({ command: 'x', args: { port: port1 }, transfer: [port1] }),
      channel.invoke({ command: 'y' }),
    ];

    expect(transport.transfers).toEqual([[port1], undefined]);
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
    await Promise.allSettled(calls);
    port1.close();
  });

  test('a handler that answers an IPCTransfer sends the result with its transfer list', async () => {
    const transport = new TestIPCTransport();
    const channel = new IPCChannel({ remote: 'a', transport });
    const { port1 } = new MessageChannel();

    channels.push(channel);
    channel.handle({
      command: 'give',
      handler: () => {
        return new IPCTransfer({ result: { port: port1 }, transfer: [port1] });
      },
    });
    transport.push({ message: { type: IPCMessageTypes.INVOKE, id: '7', command: 'give' } });
    await flush();

    expect(transport.sent).toEqual([
      { type: IPCMessageTypes.RESULT, id: '7', result: { port: port1 } },
    ]);
    expect(transport.transfers).toEqual([[port1]]);
    port1.close();
  });
});
