import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { DurationUnits } from '@venizia/ignis-helpers/common';
import {
  ForeignFrame,
  ForeignFrameSandboxes,
  type IForeignFrameIframeOptions,
  type TForeignFrameHistory,
} from '../../../foreign/frame/index.ts';
import { DirectIPCTransport, ForeignEvents, IPCMessageTypes } from '../../../foreign/ipc/index.ts';
import type { TIPCRateLimit } from '../../../foreign/ipc/index.ts';
import { PortIPCTransport } from '../../../foreign/ipc/transports/port.transport.ts';
import {
  ForeignFrameMessageTypes,
  type IForeignProvider,
  type IForeignRemote,
} from '../../../foreign/wire/index.ts';
import { flush, rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const URL_OF_FRAME = 'https://widgets.example/app';

const ORIGIN = 'https://widgets.example';

interface IPosted {
  data: unknown;
  origin: string;
  ports: MessagePort[];
}

interface IFakeFrame {
  posted: IPosted[];
  window: { postMessage(data: unknown, origin: string, ports?: MessagePort[]): void };
}

const makeFakeFrame = (): IFakeFrame => {
  const posted: IPosted[] = [];

  return {
    posted,
    window: {
      postMessage: (data, origin, ports) => {
        posted.push({ data, origin, ports: ports ?? [] });
      },
    },
  };
};

const providerOf = (remote: IForeignRemote): IForeignProvider => {
  const loaded = remote.load({ isFresh: false });
  const make =
    typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, 'default') : undefined;

  if (typeof make !== 'function') {
    throw new Error('the remote did not load a provider');
  }

  return make();
};

const portOf = (opts: { frame: IFakeFrame; index: number }): MessagePort => {
  const [port] = opts.frame.posted[opts.index]?.ports ?? [];

  if (!port) {
    throw new Error('no port was posted');
  }

  return port;
};

const startRender = (opts: {
  iframe?: IForeignFrameIframeOptions;
  history?: TForeignFrameHistory;
  isFullyIsolated?: boolean;
  url?: string;
  contractVersion?: string;
  connectTimeout?: number;
  timeout?: number;
  rateLimit?: TIPCRateLimit;
  signal?: AbortSignal;
}): {
  provider: IForeignProvider;
  dom: HTMLElement;
  iframe: HTMLIFrameElement;
  frame: IFakeFrame;
  host: ReturnType<typeof DirectIPCTransport.pair>;
  rendered: Promise<void>;
} => {
  const remote = ForeignFrame.remote({
    name: 'widgets',
    url: opts.url ?? URL_OF_FRAME,
    isFullyIsolated: opts.isFullyIsolated,
    iframe: opts.iframe,
    history: opts.history,
    contractVersion: opts.contractVersion,
    connectTimeout:
      opts.connectTimeout === undefined
        ? undefined
        : { value: opts.connectTimeout, unit: DurationUnits.MILLISECOND },
    timeout:
      opts.timeout === undefined
        ? undefined
        : { value: opts.timeout, unit: DurationUnits.MILLISECOND },
  });
  const provider = providerOf(remote);
  const dom = document.createElement('div');
  const host = DirectIPCTransport.pair();
  const rendered = Promise.resolve(
    provider.render({ dom, transport: host.child, rateLimit: opts.rateLimit, signal: opts.signal }),
  );
  const iframe = dom.querySelector('iframe');

  if (!iframe) {
    throw new Error('no iframe was appended');
  }

  const frame = makeFakeFrame();

  Object.defineProperty(iframe, 'contentWindow', { value: frame.window, configurable: true });

  return { provider, dom, iframe, frame, host, rendered };
};

const sendFromFrame = (opts: {
  frame: IFakeFrame;
  origin?: string;
  source?: unknown;
  data: unknown;
}): void => {
  const event = new MessageEvent('message', { data: opts.data, origin: opts.origin ?? ORIGIN });

  Object.defineProperty(event, 'source', { value: opts.source ?? opts.frame.window });
  globalThis.dispatchEvent(event);
};

const CONNECT = { type: ForeignFrameMessageTypes.CONNECT, contractVersion: '1' };

describe('ForeignFrame.remote', () => {
  test('puts a sandboxed iframe in the container and the frame origin on the port message', async () => {
    const { iframe, frame, rendered, provider } = startRender({ contractVersion: '1' });

    expect(iframe.getAttribute('src')).toBe(URL_OF_FRAME);
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-same-origin');
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(provider.isRelay).toBe(true);

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    expect(frame.posted).toHaveLength(1);
    expect(frame.posted[0]?.origin).toBe(ORIGIN);
    expect(frame.posted[0]?.data).toEqual({ type: ForeignFrameMessageTypes.CONNECTED });
    expect(frame.posted[0]?.ports).toHaveLength(1);
  });

  test('relays messages both ways between the host transport and the frame port', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });
    const fromHost: unknown[] = [];
    const fromFrame: unknown[] = [];

    framePort.subscribe({
      handler: ({ message }) => {
        return fromHost.push(message);
      },
    });
    host.parent.subscribe({
      handler: ({ message }) => {
        return fromFrame.push(message);
      },
    });

    host.parent.send({
      message: { type: IPCMessageTypes.INVOKE, id: '1', command: 'ping' },
    });
    framePort.send({ message: { type: IPCMessageTypes.RESULT, id: '9', result: 'pong' } });
    await Bun.sleep(20);

    expect(fromHost).toEqual([{ type: IPCMessageTypes.INVOKE, id: '1', command: 'ping' }]);
    expect(fromFrame).toEqual([{ type: IPCMessageTypes.RESULT, id: '9', result: 'pong' }]);
  });

  test('events of the frame count against the rate limit before the history acts on them', async () => {
    const { frame, rendered, iframe } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });

    const resize = (height: number) => {
      framePort.send({
        message: {
          type: IPCMessageTypes.EMIT,
          event: ForeignEvents.RESIZE,
          data: { height },
        },
      });
    };

    for (let sent = 0; sent < 100; sent += 1) {
      resize(10);
    }

    await Bun.sleep(30);
    expect(iframe.style.height).toBe('10px');

    for (let sent = 0; sent < 50; sent += 1) {
      resize(999);
    }

    await Bun.sleep(30);
    expect(iframe.style.height).toBe('10px');
  });

  test('only events count against the limit: answers of the frame leave the slots of the history alone', async () => {
    const { frame, rendered, iframe } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });

    for (let sent = 0; sent < 150; sent += 1) {
      framePort.send({ message: { type: IPCMessageTypes.RESULT, id: String(sent), result: 1 } });
    }

    framePort.send({
      message: {
        type: IPCMessageTypes.EMIT,
        event: ForeignEvents.RESIZE,
        data: { height: 321 },
      },
    });
    await Bun.sleep(30);

    expect(iframe.style.height).toBe('321px');
  });

  test('the limit the host resolved for the remote bounds the events of the frame', async () => {
    const { frame, rendered, iframe } = startRender({
      contractVersion: '1',
      rateLimit: { use: true, limit: 20, window: { value: 1, unit: DurationUnits.SECOND } },
    });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });

    const resize = (height: number) => {
      framePort.send({
        message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.RESIZE, data: { height } },
      });
    };

    for (let sent = 0; sent < 20; sent += 1) {
      resize(10);
    }

    resize(999);
    await Bun.sleep(30);

    expect(iframe.style.height).toBe('10px');
  });

  test('a limit that is off lets every event of the frame through', async () => {
    const { frame, rendered, iframe } = startRender({
      contractVersion: '1',
      rateLimit: { use: false },
    });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });

    for (let sent = 0; sent < 150; sent += 1) {
      framePort.send({
        message: {
          type: IPCMessageTypes.EMIT,
          event: ForeignEvents.RESIZE,
          data: { height: sent + 1 },
        },
      });
    }

    await Bun.sleep(30);

    expect(iframe.style.height).toBe('150px');
  });

  test('drops what does not have the shape of a message', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const port = portOf({ frame, index: 0 });
    const received: unknown[] = [];

    host.parent.subscribe({
      handler: ({ message }) => {
        return received.push(message);
      },
    });
    port.postMessage({ type: 'NOT_A_TYPE' });
    port.postMessage('text');
    await Bun.sleep(20);
    await flush();

    expect(received).toEqual([]);
  });

  test('refuses a different contract version with 409 and tells the frame', async () => {
    const { frame, rendered } = startRender({ contractVersion: '2' });
    const failure = rejectionOf({ task: rendered });

    sendFromFrame({ frame, data: CONNECT });

    const result2 = await failure;
    expect(result2).toMatchObject({
      statusCode: 409,
      normalized: { code: 'foreign.contract_mismatch' },
    });
    expect(frame.posted[0]?.data).toMatchObject({ type: ForeignFrameMessageTypes.CONNECT_ERROR });
    expect(frame.posted[0]?.ports).toHaveLength(0);
  });

  test('ignores a CONNECT from another origin or another window, then times out', async () => {
    const { frame, rendered, iframe } = startRender({ contractVersion: '1', connectTimeout: 40 });
    const failure = rejectionOf({ task: rendered });

    sendFromFrame({ frame, origin: 'https://evil.example', data: CONNECT });
    sendFromFrame({ frame, source: makeFakeFrame().window, data: CONNECT });

    const result3 = await failure;
    expect(result3).toMatchObject({
      statusCode: 504,
      normalized: { code: 'foreign.frame_unreachable' },
    });
    expect(frame.posted).toHaveLength(0);
    expect(iframe.isConnected).toBe(false);
  });

  test('a connect that cannot be answered rejects with 502 and removes the iframe', async () => {
    const { frame, rendered } = startRender({ contractVersion: '1' });
    const failure = rejectionOf({ task: rendered });

    frame.window.postMessage = () => {
      throw new Error('detached');
    };

    sendFromFrame({ frame, data: CONNECT });

    const result4 = await failure;
    expect(result4).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.frame_unreachable' },
    });
  });

  test('a reloaded frame with another contract version loses the port', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });
    const seen: unknown[] = [];

    framePort.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    sendFromFrame({
      frame,
      data: { type: ForeignFrameMessageTypes.CONNECT, contractVersion: '2' },
    });
    host.parent.send({ message: { type: IPCMessageTypes.EMIT, event: 'tick' } });
    await Bun.sleep(20);

    expect(seen).toEqual([]);
  });

  test('a reloaded frame replaces the port', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;
    sendFromFrame({ frame, data: CONNECT });

    expect(frame.posted).toHaveLength(2);

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 1 }) });
    const seen: unknown[] = [];

    framePort.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    host.parent.send({ message: { type: IPCMessageTypes.EMIT, event: 'tick' } });
    await Bun.sleep(20);

    expect(seen).toEqual([{ type: IPCMessageTypes.EMIT, event: 'tick' }]);
  });

  test('a reloaded frame answers the calls in flight with a closed channel at once', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const seen: unknown[] = [];

    host.parent.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    host.parent.send({ message: { type: IPCMessageTypes.INVOKE, id: 'call-1', command: 'slow' } });
    await Bun.sleep(10);
    sendFromFrame({ frame, data: CONNECT });
    await Bun.sleep(10);

    expect(seen).toMatchObject([
      { type: IPCMessageTypes.ERROR, id: 'call-1', error: { code: 'ipc.channel_closed' } },
    ]);
  });

  test('a reload into another contract version fails the calls in flight at once', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const seen: unknown[] = [];

    host.parent.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    host.parent.send({ message: { type: IPCMessageTypes.INVOKE, id: 'call-3', command: 'slow' } });
    await Bun.sleep(10);
    sendFromFrame({
      frame,
      data: { type: ForeignFrameMessageTypes.CONNECT, contractVersion: '2' },
    });
    await Bun.sleep(10);

    expect(seen).toMatchObject([
      { type: IPCMessageTypes.ERROR, id: 'call-3', error: { code: 'ipc.channel_closed' } },
    ]);
  });

  test('connecting does not send the deep link, READY does', async () => {
    globalThis.history.replaceState(null, '', '/deep');

    const { frame, rendered } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });
    const seen: unknown[] = [];

    framePort.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    await Bun.sleep(20);

    expect(seen).toEqual([]);

    framePort.send({ message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.READY } });
    await Bun.sleep(20);

    expect(seen).toEqual([
      { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/deep' } },
    ]);
    globalThis.history.replaceState(null, '', '/');
  });

  test('a call the frame answered is not failed by a reload', async () => {
    const { frame, rendered, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });
    const seen: unknown[] = [];

    host.parent.subscribe({
      handler: ({ message }) => {
        return seen.push(message);
      },
    });
    host.parent.send({ message: { type: IPCMessageTypes.INVOKE, id: 'call-2', command: 'fast' } });
    await Bun.sleep(10);
    framePort.send({ message: { type: IPCMessageTypes.RESULT, id: 'call-2', result: 1 } });
    await Bun.sleep(10);
    sendFromFrame({ frame, data: CONNECT });
    await Bun.sleep(10);

    expect(seen).toEqual([{ type: IPCMessageTypes.RESULT, id: 'call-2', result: 1 }]);
  });

  test('an abort settles the render at once', async () => {
    const controller = new AbortController();
    const { rendered, dom } = startRender({
      contractVersion: '1',
      connectTimeout: 5000,
      signal: controller.signal,
    });
    const started = Date.now();

    controller.abort();

    const error = await rejectionOf({ task: rendered });

    expect(Date.now() - started).toBeLessThan(500);
    expect(error).toBeDefined();
    expect(dom.querySelector('iframe')).toBeNull();
  });

  test('destroy while the frame has not connected settles the render at once', async () => {
    const { rendered, provider, dom } = startRender({ contractVersion: '1', connectTimeout: 5000 });
    const started = Date.now();

    await provider.destroy({ dom });

    await rejectionOf({ task: rendered });

    expect(Date.now() - started).toBeLessThan(500);
  });

  test('destroy removes the iframe and closes the transport', async () => {
    const { frame, rendered, provider, dom, host } = startRender({ contractVersion: '1' });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;
    await provider.destroy({ dom });

    expect(dom.querySelector('iframe')).toBeNull();
    expect(host.parent.isClosed).toBe(true);
  });

  test('rejects a url that is not http(s) or has the host origin', () => {
    for (const url of ['javascript:alert(1)', 'not a url', 'http://localhost/inside']) {
      expect(() => {
        return ForeignFrame.remote({ name: 'widgets', url });
      }).toThrow();
    }
  });

  test('the timeout of the calls does not set how long the frame has to connect', async () => {
    const { rendered, provider, dom } = startRender({ contractVersion: '1', timeout: 20 });

    const state = await Promise.race([
      rendered.then(
        () => {
          return 'settled';
        },
        () => {
          return 'settled';
        },
      ),
      Bun.sleep(150).then(() => {
        return 'waiting';
      }),
    ]);

    expect(state).toBe('waiting');
    await provider.destroy({ dom });
    await rejectionOf({ task: rendered });
  });

  test('refuses a connect timeout of zero or less', () => {
    for (const value of [0, -5]) {
      expect(() => {
        return ForeignFrame.remote({
          name: 'widgets',
          url: URL_OF_FRAME,
          connectTimeout: { value, unit: DurationUnits.SECOND },
        });
      }).toThrow();
    }
  });

  describe('isFullyIsolated', () => {
    test('leaves allow-same-origin out of the sandbox', () => {
      const { iframe } = startRender({ isFullyIsolated: true });

      expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
    });

    test('accepts the null origin of its own window and answers to any origin', async () => {
      const { frame, rendered } = startRender({ isFullyIsolated: true, contractVersion: '1' });

      sendFromFrame({ frame, origin: 'null', data: CONNECT });
      await rendered;

      expect(frame.posted[0]?.origin).toBe('*');
      expect(frame.posted[0]?.ports).toHaveLength(1);
    });

    test('refuses the null origin of another window', async () => {
      const { frame, rendered, provider, dom } = startRender({ isFullyIsolated: true });

      sendFromFrame({ frame, origin: 'null', source: makeFakeFrame().window, data: CONNECT });
      await flush();

      expect(frame.posted).toHaveLength(0);
      await provider.destroy({ dom });
      await rejectionOf({ task: rendered });
    });

    test('without the option the null origin is refused', async () => {
      const { frame, rendered, provider, dom } = startRender({});

      sendFromFrame({ frame, origin: 'null', data: CONNECT });
      await flush();

      expect(frame.posted).toHaveLength(0);
      await provider.destroy({ dom });
      await rejectionOf({ task: rendered });
    });

    test('still refuses a url on the origin of the host', () => {
      expect(() => {
        return ForeignFrame.remote({
          name: 'widgets',
          url: globalThis.location.origin,
          isFullyIsolated: true,
        });
      }).toThrow();
    });

    test('a refused contract goes to any origin too', async () => {
      const { frame, rendered, provider, dom } = startRender({
        isFullyIsolated: true,
        contractVersion: '1',
      });
      const failure = rejectionOf({ task: rendered });

      sendFromFrame({
        frame,
        origin: 'null',
        data: { type: ForeignFrameMessageTypes.CONNECT, contractVersion: '2' },
      });
      await failure;

      expect(frame.posted[0]?.origin).toBe('*');
      expect(frame.posted[0]?.data).toMatchObject({ type: ForeignFrameMessageTypes.CONNECT_ERROR });
      await provider.destroy({ dom });
    });
  });

  test('the iframe option sets the attributes of the element and wins over the defaults', () => {
    const { iframe } = startRender({
      iframe: {
        allow: 'camera; clipboard-write',
        className: 'panel',
        loading: 'lazy',
        title: 'Notes panel',
        referrerPolicy: 'origin',
        style: { border: '1px solid red' },
      },
    });

    expect(iframe.getAttribute('allow')).toBe('camera; clipboard-write');
    expect(iframe.className).toBe('panel');
    expect(iframe.getAttribute('loading')).toBe('lazy');
    expect(iframe.getAttribute('title')).toBe('Notes panel');
    expect(iframe.getAttribute('referrerpolicy')).toBe('origin');
    expect(iframe.style.border).toContain('red');
    expect(iframe.style.width).toBe('100%');
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-same-origin');
  });

  test('a push interval of zero or half a millisecond is valid, a negative one says "zero or more"', () => {
    const remote = (value: number) => {
      return ForeignFrame.remote({
        name: 'widgets',
        url: URL_OF_FRAME,
        history: { use: true, pushInterval: { value, unit: DurationUnits.MILLISECOND } },
      });
    };

    expect(remote(0).name).toBe('widgets');
    expect(remote(0.5).name).toBe('widgets');
    expect(() => {
      return remote(-1);
    }).toThrow('zero or more');
    expect(() => {
      return ForeignFrame.remote({
        name: 'widgets',
        url: URL_OF_FRAME,
        connectTimeout: { value: 0, unit: DurationUnits.MILLISECOND },
      });
    }).toThrow('above zero');
  });

  test('has the remaining harmless sandbox permissions, and no top navigation', () => {
    expect(ForeignFrameSandboxes.POINTER_LOCK).toBe('allow-pointer-lock');
    expect(ForeignFrameSandboxes.PRESENTATION).toBe('allow-presentation');
    expect(ForeignFrameSandboxes.ORIENTATION_LOCK).toBe('allow-orientation-lock');
    expect(ForeignFrameSandboxes.STORAGE_ACCESS_BY_USER_ACTIVATION).toBe(
      'allow-storage-access-by-user-activation',
    );
    expect(ForeignFrameSandboxes.isValid('allow-top-navigation')).toBe(false);
    expect(ForeignFrameSandboxes.isValid('allow-top-navigation-by-user-activation')).toBe(false);
  });

  test('history use false keeps the address bar of the host, and a RESIZE still sizes the frame', async () => {
    globalThis.history.replaceState(null, '', '/');

    const { frame, rendered, iframe } = startRender({
      contractVersion: '1',
      history: { use: false },
    });

    sendFromFrame({ frame, data: CONNECT });
    await rendered;

    const framePort = new PortIPCTransport({ port: portOf({ frame, index: 0 }) });

    framePort.send({
      message: {
        type: IPCMessageTypes.EMIT,
        event: ForeignEvents.ROUTE,
        data: { path: '/inside' },
      },
    });
    framePort.send({
      message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.RESIZE, data: { height: 321 } },
    });
    await flush();
    await Bun.sleep(50);

    expect(globalThis.location.pathname).toBe('/');
    expect(iframe.style.height).toBe('321px');
  });

  test('lets the frame open a popup that escapes the sandbox, when asked', () => {
    expect(ForeignFrameSandboxes.POPUPS_TO_ESCAPE_SANDBOX).toBe('allow-popups-to-escape-sandbox');
  });

  test('adds the permissions the app lists and drops values that are not permissions', async () => {
    const remote: IForeignRemote = Reflect.apply(ForeignFrame.remote, ForeignFrame, [
      {
        name: 'widgets',
        url: URL_OF_FRAME,
        connectTimeout: { value: 20, unit: DurationUnits.MILLISECOND },
        sandbox: ['allow-popups', 'allow-top-navigation'],
      },
    ]);
    const provider = providerOf(remote);
    const dom = document.createElement('div');
    const host = DirectIPCTransport.pair();

    const pending = rejectionOf({
      task: Promise.resolve(provider.render({ dom, transport: host.child })),
    });

    expect(dom.querySelector('iframe')?.getAttribute('sandbox')).toBe(
      'allow-scripts allow-forms allow-same-origin allow-popups',
    );
    await pending;
  });
});
