import {
  afterAll,
  afterEach,
  beforeEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';

import { FrameHistory } from '../../../foreign/frame/history.ts';
import { ForeignContract } from '../../../foreign/ipc/contracts/foreign.contract.ts';
import { ForeignEvents } from '../../../foreign/ipc/common/constants/index.ts';
import { IPCMessageTypes } from '../../../foreign/ipc/common/constants/index.ts';
import { type TIPCMessage } from '../../../foreign/ipc/common/types.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const open = (): {
  history: FrameHistory;
  frame: HTMLIFrameElement;
  sent: TIPCMessage[];
} => {
  const sent: TIPCMessage[] = [];
  const frame = document.createElement('iframe');
  const history = new FrameHistory({
    basePath: '/notes',
    frame,
    pushGap: 500,
    isRouting: true,
    send: ({ message }) => {
      sent.push(message);
    },
  });

  return { history, frame, sent };
};

const ready: TIPCMessage = { type: IPCMessageTypes.EMIT, event: ForeignEvents.READY };

const route = (path: unknown): TIPCMessage => {
  return { type: IPCMessageTypes.EMIT, event: ForeignEvents.ROUTE, data: { path } };
};

const settle = (): Promise<void> => {
  return Bun.sleep(50);
};

beforeEach(() => {
  globalThis.history.replaceState(null, '', '/notes');
});

afterEach(() => {
  mock.restore();
});

describe('FrameHistory', () => {
  test('writes the route of the frame under the base path', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    history.handle({ message: route('/orders') });
    await settle();

    expect(push).toHaveBeenCalledTimes(1);
    expect(globalThis.location.pathname).toBe('/notes/orders');
    history.close();
  });

  test('200 routes in a loop make at most one write for each animation frame and the last path wins', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    for (let index = 0; index < 200; index += 1) {
      history.handle({ message: route(`/page-${index}`) });
    }

    await settle();

    expect(push.mock.calls.length).toBeLessThan(5);
    expect(globalThis.location.pathname).toBe('/notes/page-199');
    history.close();
  });

  test('a SecurityError from the browser is kept and written later, never thrown', async () => {
    const real = globalThis.history.pushState.bind(globalThis.history);
    let remaining = 1;

    spyOn(globalThis.history, 'pushState').mockImplementation((state, title, url) => {
      if (remaining > 0) {
        remaining -= 1;
        throw new DOMException('too many', 'SecurityError');
      }

      real(state, title, url);
    });

    const { history } = open();

    history.handle({ message: route('/late') });
    await Bun.sleep(1100);

    expect(globalThis.location.pathname).toBe('/notes/late');
    history.close();
  });

  test('drops a path that is not a plain absolute path of the host', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    for (const path of [
      '//evil.example',
      'https://evil.example',
      'no-slash',
      '/a\\b',
      '/a\nb',
      '/../admin',
      '/a/%2e%2e/admin',
      '/a/%2E%2E/admin',
      '/a%2fb',
      '/a%5cb',
      '/x?redirect=https://evil.example',
      '/x#frag',
      '/a/%zz',
      7,
      undefined,
    ]) {
      history.handle({ message: route(path) });
    }

    history.handle({ message: route(`/${'x'.repeat(2100)}`) });
    await settle();

    expect(push).not.toHaveBeenCalled();
    history.close();
  });

  test('a second route within the push interval replaces the entry, so the frame cannot fill Back', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const replace = spyOn(globalThis.history, 'replaceState');
    const { history } = open();

    history.handle({ message: route('/one') });
    await settle();
    history.handle({ message: route('/two') });
    await settle();

    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(globalThis.location.pathname).toBe('/notes/two');
    history.close();
  });

  test('a Back before the write drops the route that waited', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    history.handle({ message: route('/late') });
    globalThis.history.replaceState(null, '', '/notes/back');
    globalThis.dispatchEvent(new PopStateEvent('popstate'));
    await settle();

    expect(push).not.toHaveBeenCalled();
    expect(globalThis.location.pathname).toBe('/notes/back');
    history.close();
  });

  test('a route that arrives after the user left the base path writes nothing', async () => {
    globalThis.history.replaceState(null, '', '/notes');

    const push = spyOn(globalThis.history, 'pushState');
    const replace = spyOn(globalThis.history, 'replaceState');
    const { history } = open();

    history.handle({ message: route('/late') });
    globalThis.history.replaceState(null, '', '/elsewhere');
    replace.mockClear();
    await settle();

    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(globalThis.location.pathname).toBe('/elsewhere');
    history.close();
  });

  test('a route that arrives when the user is already outside the base path writes nothing', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    globalThis.history.replaceState(null, '', '/elsewhere');
    history.handle({ message: route('/late') });
    await settle();

    expect(push).not.toHaveBeenCalled();
    expect(globalThis.location.pathname).toBe('/elsewhere');
    history.close();
  });

  test('a click after the interval that follows a NAVIGATE pushes, a redirect inside it replaces', async () => {
    globalThis.history.replaceState(null, '', '/notes/deep');

    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    history.handle({ message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.READY } });
    history.handle({ message: route('/redirected') });
    await settle();

    expect(push).not.toHaveBeenCalled();
    expect(globalThis.location.pathname).toBe('/notes/redirected');

    const later = Date.now() + 5000;
    const now = spyOn(Date, 'now').mockReturnValue(later);

    history.handle({ message: route('/clicked') });
    await settle();
    now.mockRestore();

    expect(push).toHaveBeenCalledTimes(1);
    expect(globalThis.location.pathname).toBe('/notes/clicked');
    history.close();
  });

  test('a replace keeps the history state of the host router', async () => {
    globalThis.history.replaceState(null, '', '/notes');

    const { history } = open();

    history.handle({ message: route('/first') });
    await settle();
    globalThis.history.replaceState({ key: 'router-1' }, '', '/notes/first');
    history.handle({ message: route('/second') });
    await settle();

    expect(globalThis.location.pathname).toBe('/notes/second');
    expect(globalThis.history.state).toEqual({ key: 'router-1' });
    history.close();
  });

  test('a route equal to the address already shown writes nothing', async () => {
    globalThis.history.replaceState(null, '', '/notes/same');

    const push = spyOn(globalThis.history, 'pushState');
    const { history } = open();

    history.handle({ message: route('/same') });
    await settle();

    expect(push).not.toHaveBeenCalled();
    history.close();
  });

  test('RESIZE takes a tall page and refuses a height that is not finite', () => {
    const { history, frame } = open();

    history.handle({
      message: {
        type: IPCMessageTypes.EMIT,
        event: ForeignEvents.RESIZE,
        data: { height: 250000 },
      },
    });
    history.handle({
      message: {
        type: IPCMessageTypes.EMIT,
        event: ForeignEvents.RESIZE,
        data: { height: Infinity },
      },
    });

    expect(frame.style.height).toBe('250000px');
    history.close();
  });

  test('RESIZE sets the height of the iframe and ignores a value that is not a size', () => {
    const { history, frame } = open();

    history.handle({
      message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.RESIZE, data: { height: 320 } },
    });
    history.handle({
      message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.RESIZE, data: { height: -5 } },
    });

    expect(frame.style.height).toBe('320px');
    history.close();
  });

  test('pushInterval is the time a route waits before it adds an entry', async () => {
    const push = spyOn(globalThis.history, 'pushState');
    const frame = document.createElement('iframe');
    const history = new FrameHistory({
      basePath: '/notes',
      frame,
      pushGap: 10,
      isRouting: true,
      send: () => {},
    });

    history.handle({ message: route('/a') });
    await settle();
    history.handle({ message: route('/b') });
    await settle();

    expect(push).toHaveBeenCalledTimes(2);
    history.close();
  });

  test('a base that is not ASCII is the base the address bar writes', () => {
    globalThis.history.replaceState(null, '', '/ghi-ch%C3%BA/two');

    const sent: TIPCMessage[] = [];
    const history = new FrameHistory({
      basePath: '/ghi-chú',
      frame: document.createElement('iframe'),
      pushGap: 500,
      isRouting: true,
      send: ({ message }) => {
        sent.push(message);
      },
    });

    history.handle({ message: ready });

    expect(sent).toEqual([
      { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/two' } },
    ]);
    history.close();
  });

  test('Back and Forward send NAVIGATE with the path under the base', () => {
    const { history, sent } = open();

    globalThis.history.pushState(null, '', '/notes/two');
    globalThis.dispatchEvent(new PopStateEvent('popstate'));

    expect(sent).toEqual([
      { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/two' } },
    ]);
    history.close();
  });

  describe('where the browser has the Navigation API', () => {
    let entry = new EventTarget();

    beforeEach(() => {
      entry = new window.EventTarget();
      Object.defineProperty(globalThis, 'navigation', { value: entry, configurable: true });
    });

    afterEach(() => {
      Reflect.deleteProperty(globalThis, 'navigation');
    });

    test('a link of the host inside the base path sends NAVIGATE', () => {
      const { history, sent } = open();

      globalThis.history.pushState(null, '', '/notes/7');
      entry.dispatchEvent(new Event('currententrychange'));

      expect(sent).toEqual([
        { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/7' } },
      ]);
      history.close();
    });

    test('the write of the host for a ROUTE of the frame sends nothing back', async () => {
      const real = globalThis.history.pushState.bind(globalThis.history);

      spyOn(globalThis.history, 'pushState').mockImplementation((...args) => {
        real(...args);
        entry.dispatchEvent(new Event('currententrychange'));
      });

      const { history, sent } = open();

      history.handle({ message: route('/two') });
      await settle();

      expect(globalThis.location.pathname).toBe('/notes/two');
      expect(sent).toEqual([]);
      history.close();
    });

    test('a path with letters outside ASCII is written without an echo and a host link to it is understood', async () => {
      const real = globalThis.history.pushState.bind(globalThis.history);

      spyOn(globalThis.history, 'pushState').mockImplementation((...args) => {
        real(...args);
        entry.dispatchEvent(new Event('currententrychange'));
      });

      const { history, sent } = open();

      history.handle({ message: route('/ghi-chú') });
      await settle();

      expect(sent).toEqual([]);

      globalThis.history.pushState(null, '', '/notes/tạo-mới');

      expect(sent).toEqual([
        {
          type: IPCMessageTypes.EMIT,
          event: ForeignEvents.NAVIGATE,
          data: { path: '/t%E1%BA%A1o-m%E1%BB%9Bi' },
        },
      ]);
      history.close();
    });

    test('a push or Back to the path the frame last told still sends NAVIGATE, a replace does not', () => {
      globalThis.history.replaceState(null, '', '/notes/one');

      const { history, sent } = open();

      const event = (navigationType: string): Event => {
        return Object.assign(new Event('currententrychange'), { navigationType });
      };

      entry.dispatchEvent(event('replace'));
      expect(sent).toEqual([]);

      entry.dispatchEvent(event('push'));
      entry.dispatchEvent(event('traverse'));

      expect(sent).toHaveLength(2);
      history.close();
    });

    test('a path in raw and in encoded form is the same page: a late answer pushes nothing', async () => {
      const push = spyOn(globalThis.history, 'pushState');
      const { history } = open();

      history.handle({ message: route('/ghi-chú') });
      await settle();
      await Bun.sleep(600);
      history.handle({ message: route('/ghi-ch%C3%BA') });
      await settle();

      expect(push).toHaveBeenCalledTimes(1);
      history.close();
    });

    test('a page with an encoded percent reaches the frame unchanged', () => {
      globalThis.history.replaceState(null, '', '/notes/100%25');

      const { history, sent } = open();

      history.handle({ message: ready });

      expect(sent).toEqual([
        { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/100%25' } },
      ]);
      history.close();
    });

    test('a popstate says nothing and a close stops the listening', () => {
      const { history, sent } = open();

      globalThis.history.pushState(null, '', '/notes/two');
      globalThis.dispatchEvent(new PopStateEvent('popstate'));
      history.close();
      entry.dispatchEvent(new Event('currententrychange'));

      expect(sent).toEqual([]);
    });
  });

  test('announce tells a frame that connects which page the address bar shows', () => {
    globalThis.history.replaceState(null, '', '/notes/deep');

    const { history, sent } = open();

    history.handle({ message: ready });

    expect(sent).toEqual([
      { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/deep' } },
    ]);
    history.close();
  });

  test('READY from the frame is answered with the page the address bar shows', () => {
    globalThis.history.replaceState(null, '', '/notes/deep');

    const { history, sent } = open();

    history.handle({ message: { type: IPCMessageTypes.EMIT, event: ForeignEvents.READY } });

    expect(sent).toEqual([
      { type: IPCMessageTypes.EMIT, event: ForeignEvents.NAVIGATE, data: { path: '/deep' } },
    ]);
    history.close();
  });

  test('the route a frame answers a NAVIGATE with replaces the entry and never adds one', async () => {
    globalThis.history.replaceState(null, '', '/notes/old');

    const push = spyOn(globalThis.history, 'pushState');
    const replace = spyOn(globalThis.history, 'replaceState');
    const { history } = open();

    globalThis.dispatchEvent(new PopStateEvent('popstate'));
    history.handle({ message: route('/redirected') });
    await Bun.sleep(600);

    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(globalThis.location.pathname).toBe('/notes/redirected');
    history.close();
  });

  test('a popstate outside the base path says nothing to the frame', () => {
    const { history, sent } = open();

    globalThis.history.pushState(null, '', '/elsewhere');
    globalThis.dispatchEvent(new PopStateEvent('popstate'));

    expect(sent).toEqual([]);
    history.close();
  });

  test('the contract schemas accept a valid payload and refuse an invalid one', async () => {
    const { ROUTE, RESIZE, ERROR } = ForeignContract.events;

    const result = await ROUTE.schema['~standard'].validate({ path: '/a' });
    expect(result).toEqual({ value: { path: '/a' } });
    const result2 = await ROUTE.schema['~standard'].validate({ path: '//a' });
    expect(result2).toHaveProperty('issues');
    const result3 = await RESIZE.schema['~standard'].validate({ height: 0 });
    expect(result3).toHaveProperty('issues');
    const result4 = await ERROR.schema['~standard'].validate({ message: 'x' });
    expect(result4).toEqual({ value: { message: 'x' } });
  });
});
