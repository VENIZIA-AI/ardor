import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act } from 'react';
import { HTTP } from '@venizia/ignis-helpers/common';
import { DirectIPCTransport, IPCChannel, IPCErrorCodes } from '../../../foreign/ipc/index.ts';
import { type IIPCChannelHandle } from '../../../foreign/remote/react/ipc.hook.ts';
import { IPCChannelHook, IPCChannelProvider } from '../../../foreign/remote/index.ts';
import { TestCommands, TestContract, TestEvents } from '../ipc/ipc.fixture.ts';
import { expectIPCError, flush } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const ShellContract = TestContract;

const InventoryContract = TestContract;

type TShellHandle = IIPCChannelHandle<typeof InventoryContract, typeof ShellContract>;

const useShellChannel = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const pair = () => {
  const transports = DirectIPCTransport.pair();
  const host = new IPCChannel({
    remote: 'inventory',
    transport: transports.parent,
  });
  const remote = new IPCChannel({
    remote: 'shell',
    transport: transports.child,
  });

  return { host, remote };
};

const Probe = (props: { onHandle: (handle: TShellHandle) => void }): ReactElement => {
  props.onHandle(useShellChannel());

  return createElement('span', null, 'ok');
};

const mountTree = async (opts: { element: ReactElement }) => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);

  await act(async () => {
    root.render(opts.element);
  });

  return { container, root };
};

const errorOf = (opts: { element: ReactElement }): unknown => {
  try {
    renderToString(opts.element);

    return undefined;
  } catch (error) {
    return error;
  }
};

describe('IPCChannelHook', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterAll(async () => {
    await unregisterDom();
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  test('useChannel gives a handle whose invoke is answered by the host side', async () => {
    const { host, remote } = pair();

    host.handle({
      command: TestCommands.GET_TOKEN,
      handler: (opts) => {
        return { token: `token-for-${JSON.stringify(opts.args)}` };
      },
    });

    let handle: TShellHandle | undefined;
    const { root } = await mountTree({
      element: createElement(
        IPCChannelProvider,
        { channel: remote },
        createElement(Probe, {
          onHandle: (value) => {
            handle = value;
          },
        }),
      ),
    });

    const answer = await handle?.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'inventory' },
    });

    expect(answer).toEqual({ token: 'token-for-{"scope":"inventory"}' });

    await act(async () => {
      root.unmount();
    });
  });

  test('emit and listen go through the channel', async () => {
    const { host, remote } = pair();
    const heard: unknown[] = [];
    const sent: unknown[] = [];

    host.listen({
      event: TestEvents.THEME_CHANGED,
      handler: (opts) => {
        sent.push(opts.data);
      },
    });

    let handle: TShellHandle | undefined;

    await mountTree({
      element: createElement(
        IPCChannelProvider,
        { channel: remote },
        createElement(Probe, {
          onHandle: (value) => {
            handle = value;
          },
        }),
      ),
    });

    const stop = handle?.listen({
      event: TestEvents.THEME_CHANGED,
      handler: (opts) => {
        heard.push(opts.data.mode);
      },
    });

    handle?.emit({ configs: InventoryContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    host.emit({ configs: ShellContract.events.THEME_CHANGED, data: { mode: 'light' } });
    await flush();
    await flush();

    expect(sent).toEqual([{ mode: 'dark' }]);
    expect(heard).toEqual(['light']);

    stop?.();
  });

  test('without a channel the hook renders: invoke rejects with 503, emit drops, listen is a no-op', async () => {
    let handle: TShellHandle | undefined;
    const { container, root } = await mountTree({
      element: createElement(
        IPCChannelProvider,
        {},
        createElement(Probe, {
          onHandle: (value) => {
            handle = value;
          },
        }),
      ),
    });

    expect(container.textContent).toBe('ok');

    await expectIPCError({
      task: handle?.invoke({ command: TestCommands.PING }) ?? Promise.resolve(),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });

    const stop = handle?.listen({
      event: TestEvents.THEME_CHANGED,
      handler: () => {
        return undefined;
      },
    });

    expect(() => {
      handle?.emit({ configs: InventoryContract.events.THEME_CHANGED, data: { mode: 'dark' } });
      stop?.();
    }).not.toThrow();
    expect(typeof stop).toBe('function');

    await act(async () => {
      root.unmount();
    });
  });

  test('the hook keeps one handle across renders', async () => {
    const handles: TShellHandle[] = [];

    const tree = (): ReactElement => {
      return createElement(
        IPCChannelProvider,
        {},
        createElement(Probe, {
          onHandle: (value) => {
            handles.push(value);
          },
        }),
      );
    };

    const { root } = await mountTree({ element: tree() });

    await act(async () => {
      root.render(tree());
    });

    expect(handles.length).toBeGreaterThan(1);
    expect(new Set(handles).size).toBe(1);

    await act(async () => {
      root.unmount();
    });
  });

  test('the hook throws a clear error outside IPCChannelProvider', () => {
    const outside = errorOf({
      element: createElement(Probe, {
        onHandle: () => {
          return undefined;
        },
      }),
    });

    expect(outside).toMatchObject({ normalized: { code: 'ipc.provider_missing' } });
  });

  test('invoke is typed by the target contract', () => {
    const typed = (handle: TShellHandle) => {
      const calls = [
        handle.invoke({ command: TestCommands.PING }),
        handle.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'a' } }),
        // @ts-expect-error GET_TOKEN takes args
        handle.invoke({ command: TestCommands.GET_TOKEN }),
        // @ts-expect-error a command the contract does not define
        handle.invoke({ command: 'test.unknown' }),
      ];

      return handle
        .invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'a' } })
        .then((value) => {
          const token: string = value.token;

          return [token, calls.length];
        });
    };

    expect(typeof typed).toBe('function');
  });
});
