import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';
import { act, type ReactElement, StrictMode, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignChannelHook } from '../../../foreign/host/channel/channel.hook.ts';
import { ForeignOutlet } from '../../../foreign/host/outlet/outlet.component.tsx';
import { type IIPCChannel, IPCErrorCodes, IPCServer } from '../../../foreign/ipc/index.ts';
import { ForeignCommands } from '../../../foreign/wire/index.ts';
import { TestCommands, TestContract, TestEvents } from '../ipc/ipc.fixture.ts';
import { expectIPCError } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

afterAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  await unregisterDom();
});

const roots: Root[] = [];

afterEach(async () => {
  const pending = roots.splice(0);

  for (const root of pending) {
    await act(async () => {
      root.unmount();
    });
  }
});

const useShopChannel = ForeignChannelHook.create<{
  source: typeof TestContract;
  target: typeof TestContract;
}>();

type TShopHandle = ReturnType<typeof useShopChannel>;

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const show = async (opts: { element: ReactElement }): Promise<Root> => {
  const root = createRoot(document.createElement('div'));

  roots.push(root);
  await act(async () => {
    root.render(opts.element);
  });

  return root;
};

/** A host component that holds the handle the way an app does, and a remote that answers GET_TOKEN and CHECK_LEAVE. */
const makeShop = (opts: { leaveAnswer?: boolean; gate?: Promise<void> }) => {
  const remoteChannels: IIPCChannel[] = [];
  const { provider } = makeProvider({
    onRender: (options) => {
      if (!options.ipc) {
        return;
      }

      remoteChannels.push(options.ipc);
      options.ipc.handle({
        command: TestCommands.GET_TOKEN,
        handler: () => {
          return { token: 'shop-token' };
        },
      });

      if (opts.leaveAnswer !== undefined) {
        options.ipc.handle({
          command: ForeignCommands.CHECK_LEAVE,
          handler: () => {
            return { isAllowed: opts.leaveAnswer };
          },
        });
      }
    },
  });
  const remotes = makeRemotes({ providers: { shop: provider }, gate: opts.gate });
  const handles: { current?: TShopHandle } = {};

  const Host = (props: {
    isShown: boolean;
    useOwn?: boolean;
    other?: TShopHandle;
  }): ReactElement => {
    const own = useShopChannel();

    handles.current = own;

    return (
      <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
        {props.isShown ? (
          <ForeignOutlet remote="shop" basePath="/" channel={props.other ?? own} />
        ) : null}
      </ForeignHostContextProvider>
    );
  };

  return { Host, handles, remoteChannels };
};

const tokenOf = async (handle: TShopHandle | undefined) => {
  return handle?.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 'shop' } });
};

describe('ForeignChannelHook', () => {
  test('invoke before the remote mounts is refused, and works after', async () => {
    const gate = Promise.withResolvers<void>();
    const { Host, handles } = makeShop({ gate: gate.promise });

    await show({ element: <Host isShown /> });

    const early = tokenOf(handles.current);

    await expectIPCError({
      task: early,
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });

    gate.resolve();
    await settle();
    await settle();

    const result = await tokenOf(handles.current);
    expect(result).toEqual({ token: 'shop-token' });
  });

  test('a listener registered before the mount hears the events after it', async () => {
    const { Host, handles, remoteChannels } = makeShop({});
    const heard: string[] = [];

    const Listener = (): ReactElement => {
      const handle = useShopChannel();

      useEffect(() => {
        return handle.listen({
          event: TestEvents.THEME_CHANGED,
          handler: (opts) => {
            heard.push(opts.data.mode);
          },
        });
      }, [handle]);

      return (
        <ForeignHostContextProvider
          remotes={makeRemotes({
            providers: {
              shop: makeProvider({
                onRender: (options) => {
                  if (options.ipc) {
                    remoteChannels.push(options.ipc);
                  }
                },
              }).provider,
            },
          })}
          ipc={new IPCServer()}
        >
          <ForeignOutlet remote="shop" basePath="/" channel={handle} />
        </ForeignHostContextProvider>
      );
    };

    expect(Host).toBeDefined();
    expect(handles.current).toBeUndefined();
    await show({ element: <Listener /> });
    await settle();
    await settle();

    remoteChannels[0]?.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await settle();

    expect(heard).toEqual(['dark']);
  });

  test('hiding the outlet empties the handle', async () => {
    const { Host, handles } = makeShop({});
    const root = await show({ element: <Host isShown /> });

    await settle();
    await settle();
    const result2 = await tokenOf(handles.current);
    expect(result2).toEqual({ token: 'shop-token' });

    await act(async () => {
      root.render(<Host isShown={false} />);
    });
    await settle();
    await settle();

    await expectIPCError({
      task: tokenOf(handles.current),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('swapping the handle of a mounted outlet moves the channel to the new one', async () => {
    const { Host, handles } = makeShop({});

    const Swap = (props: { useB: boolean }): ReactElement => {
      const a = useShopChannel();
      const b = useShopChannel();

      handles.current = props.useB ? b : a;
      Reflect.set(handles, 'a', a);
      Reflect.set(handles, 'b', b);

      return <Host isShown other={props.useB ? b : a} />;
    };

    const root = await show({ element: <Swap useB={false} /> });

    await settle();
    await settle();

    const first: TShopHandle | undefined = Reflect.get(handles, 'a');

    const result3 = await tokenOf(first);
    expect(result3).toEqual({ token: 'shop-token' });

    await act(async () => {
      root.render(<Swap useB />);
    });
    await settle();
    await settle();

    const second: TShopHandle | undefined = Reflect.get(handles, 'b');

    const result4 = await tokenOf(second);
    expect(result4).toEqual({ token: 'shop-token' });
    await expectIPCError({
      task: tokenOf(Reflect.get(handles, 'a')),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('works under StrictMode', async () => {
    const { Host, handles } = makeShop({});

    await show({
      element: (
        <StrictMode>
          <Host isShown />
        </StrictMode>
      ),
    });
    await settle();
    await settle();

    const result5 = await tokenOf(handles.current);
    expect(result5).toEqual({ token: 'shop-token' });
  });
});

describe('ForeignChannelHook checkLeave', () => {
  test('a remote that answers isAllowed false blocks the leave', async () => {
    const { Host, handles } = makeShop({ leaveAnswer: false });

    await show({ element: <Host isShown /> });
    await settle();
    await settle();

    const result = await handles.current?.checkLeave();
    expect(result).toEqual({ isAllowed: false });
  });

  test('a remote that answers isAllowed true lets the user leave', async () => {
    const { Host, handles } = makeShop({ leaveAnswer: true });

    await show({ element: <Host isShown /> });
    await settle();
    await settle();

    const result2 = await handles.current?.checkLeave();
    expect(result2).toEqual({ isAllowed: true });
  });

  test('a remote that does not serve the command lets the user leave', async () => {
    const { Host, handles } = makeShop({});

    await show({ element: <Host isShown /> });
    await settle();
    await settle();

    const result3 = await handles.current?.checkLeave();
    expect(result3).toEqual({ isAllowed: true });
  });

  test('no channel (not mounted yet, or hidden) lets the user leave', async () => {
    const { Host, handles } = makeShop({ leaveAnswer: false });
    const root = await show({ element: <Host isShown /> });

    await settle();
    await settle();
    await act(async () => {
      root.render(<Host isShown={false} />);
    });
    await settle();
    await settle();

    const result4 = await handles.current?.checkLeave();
    expect(result4).toEqual({ isAllowed: true });
  });

  test('passes the timeout to the call', async () => {
    const { Host, handles } = makeShop({ leaveAnswer: false });

    await show({ element: <Host isShown /> });
    await settle();
    await settle();

    const answer = await handles.current?.checkLeave({
      timeout: { value: 1, unit: 'second' },
      signal: new AbortController().signal,
    });

    expect(answer).toEqual({ isAllowed: false });
  });
});
