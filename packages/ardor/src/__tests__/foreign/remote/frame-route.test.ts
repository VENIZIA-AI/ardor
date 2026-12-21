import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { IPCChannel } from '../../../foreign/ipc/channel/channel.ts';
import { ForeignEvents } from '../../../foreign/ipc/common/constants/index.ts';
import { ForeignContract } from '../../../foreign/ipc/contracts/foreign.contract.ts';
import { IPCContract } from '../../../foreign/ipc/index.ts';
import { PortIPCTransport } from '../../../foreign/ipc/transports/port.transport.ts';
import { ForeignFrame } from '../../../foreign/remote/index.ts';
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

type TListener = (state: { location: { pathname: string } }) => void;

/** A router with the three members syncRoute uses; navigate moves it and tells the subscribers. */
const makeRouter = (opts: { start: string }) => {
  const listeners = new Set<TListener>();
  const state = { location: { pathname: opts.start } };
  const visited: string[] = [];

  return {
    state,
    visited,
    subscribe: (listener: TListener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    navigate: (to: string) => {
      visited.push(to);
      state.location.pathname = to;

      for (const listener of listeners) {
        listener(state);
      }
    },
  };
};

/** The two ends of a channel over a real MessageChannel, as the host and the frame hold it. */
const pair = () => {
  const ports = new MessageChannel();
  const host = new IPCChannel({
    remote: 'frame',
    transport: new PortIPCTransport({ port: ports.port1 }),
  });
  const frame = new IPCChannel({
    remote: 'host',
    transport: new PortIPCTransport({ port: ports.port2 }),
  });

  return { host, frame };
};

describe('ForeignFrame.isFramed', () => {
  test('is true inside a frame and false at the top', () => {
    Object.defineProperty(globalThis, 'parent', { value: {}, configurable: true });
    expect(ForeignFrame.isFramed()).toBe(true);

    Object.defineProperty(globalThis, 'parent', { value: globalThis.window, configurable: true });
    expect(ForeignFrame.isFramed()).toBe(false);
  });
});

describe('ForeignFrame.syncRoute', () => {
  test('sends ROUTE for each new route of the router and none for the same route twice', async () => {
    const { host, frame } = pair();
    const router = makeRouter({ start: '/' });
    const seen: unknown[] = [];

    host.listen({
      event: ForeignEvents.ROUTE,
      handler: ({ req }) => {
        const data = req.valid('data');
        seen.push(data);
      },
    });
    ForeignFrame.syncRoute({ channel: frame, router });
    router.navigate('/orders');
    router.navigate('/orders');
    router.navigate('/about');
    await Bun.sleep(30);

    expect(seen).toEqual([{ path: '/orders' }, { path: '/about' }]);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('sends READY once its NAVIGATE handler is in place', async () => {
    const { host, frame } = pair();
    const router = makeRouter({ start: '/' });
    let readyCount = 0;

    host.listen({
      event: ForeignEvents.READY,
      handler: () => {
        readyCount += 1;
      },
    });
    ForeignFrame.syncRoute({ channel: frame, router });
    await Bun.sleep(30);

    expect(readyCount).toBe(1);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('moves the router on NAVIGATE and does not answer it with ROUTE', async () => {
    const { host, frame } = pair();
    const router = makeRouter({ start: '/' });
    const seen: unknown[] = [];

    host.listen({
      event: ForeignEvents.ROUTE,
      handler: ({ req }) => {
        const data = req.valid('data');
        seen.push(data);
      },
    });
    ForeignFrame.syncRoute({ channel: frame, router });
    host.emit({ configs: ForeignContract.events.NAVIGATE, data: { path: '/orders' } });
    await Bun.sleep(30);

    expect(router.visited).toEqual(['/orders']);
    expect(seen).toEqual([]);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('ignores a NAVIGATE with a path the host would not accept', async () => {
    const { host, frame } = pair();
    const router = makeRouter({ start: '/' });

    ForeignFrame.syncRoute({ channel: frame, router });
    host.emit({ configs: ForeignContract.events.NAVIGATE, data: { path: '//evil.example' } });
    await Bun.sleep(30);

    expect(router.visited).toEqual([]);
    host.close({ reason: 'HOST_CLOSED' });
  });

  test('stops both directions when the function it answered is called', async () => {
    const { host, frame } = pair();
    const router = makeRouter({ start: '/' });
    const stop = ForeignFrame.syncRoute({ channel: frame, router });

    stop();
    host.emit({ configs: ForeignContract.events.NAVIGATE, data: { path: '/orders' } });
    await Bun.sleep(30);

    expect(router.visited).toEqual([]);
    host.close({ reason: 'HOST_CLOSED' });
  });
});

describe('an event of the app own contract', () => {
  const AppContract = IPCContract.define({
    contract: {
      version: '1',
      description: 'The framed app own contract.',
      commands: {},
      events: {
        THEME_CHANGED: {
          event: 'app.theme_changed',
          description: 'The theme changed.',
          schema: {
            '~standard': {
              version: 1,
              vendor: 'test',
              validate: (value: unknown) => {
                return { value: { mode: String(Reflect.get(Object(value), 'mode')) } };
              },
            },
          },
        },
      },
    },
  });

  test('the host emits it and the framed page hears it', async () => {
    const { host, frame } = pair();
    const heard: unknown[] = [];

    frame.listen({
      event: 'app.theme_changed',
      handler: ({ req }) => {
        const data = req.valid('data');
        heard.push(data);
      },
    });
    host.emit({ configs: AppContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await Bun.sleep(30);

    expect(heard).toEqual([{ mode: 'dark' }]);
    host.close({ reason: 'HOST_CLOSED' });
  });
});
