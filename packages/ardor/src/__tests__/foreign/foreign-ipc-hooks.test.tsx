import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act } from 'react';
import { HTTP } from '@venizia/ignis-helpers/common';
import { DirectIPCCarrier, IPCChannel, IPCChannelSides, IPCErrorCodes } from '../../ipc';
import { IPCChannelHooks, type IPCChannelHandle } from '../../remote';
import { TestCommands, TestContract, TestEvents } from '../ipc/ipc.fixture';
import { flush } from '../ipc/ipc.helper';
import { registerDom, unregisterDom } from './dom.helper';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const ShellContract = TestContract;
const InventoryContract = TestContract;

type TShellHandle = IPCChannelHandle<typeof InventoryContract, typeof ShellContract>;

const hooks = IPCChannelHooks.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

const pair = () => {
  const carriers = DirectIPCCarrier.pair();
  const host = new IPCChannel({
    remote: 'inventory',
    side: IPCChannelSides.PARENT,
    carrier: carriers.parent,
  });
  const remote = new IPCChannel({
    remote: 'shell',
    side: IPCChannelSides.CHILD,
    carrier: carriers.child,
  });

  return { host, remote };
};

const Probe = (props: { onHandle: (handle: TShellHandle) => void }): ReactElement => {
  props.onHandle(hooks.useChannel());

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

describe('IPCChannelHooks', () => {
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
        hooks.provider,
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
        hooks.provider,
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

    handle?.emit({ event: TestEvents.THEME_CHANGED, data: { mode: 'dark' } });
    host.emit({ event: TestEvents.THEME_CHANGED, data: { mode: 'light' } });
    await flush();
    await flush();

    expect(sent).toEqual([{ mode: 'dark' }]);
    expect(heard).toEqual(['light']);

    stop?.();
  });

  test('useChannel throws a clear error outside the provider and without a channel', () => {
    const outside = errorOf({
      element: createElement(Probe, {
        onHandle: () => {
          return undefined;
        },
      }),
    });

    expect(outside).toMatchObject({ normalized: { code: 'ipc.provider_missing' } });

    const without = errorOf({
      element: createElement(
        hooks.provider,
        {},
        createElement(Probe, {
          onHandle: () => {
            return undefined;
          },
        }),
      ),
    });

    expect(without).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      normalized: { code: IPCErrorCodes.CHANNEL_CLOSED },
    });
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
