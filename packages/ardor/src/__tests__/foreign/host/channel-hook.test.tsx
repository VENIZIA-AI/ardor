import { act, type ReactElement, StrictMode, useEffect } from 'react';

import type { IDuration } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { LoggerFactory, LogLevels } from '@venizia/ignis-helpers/core';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import {
  ForeignChannelHook,
  ForeignChannelLinks,
  type IChannelLink,
} from '../../../foreign/host/channel/channel.hook.ts';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet } from '../../../foreign/host/outlet/outlet.component.tsx';
import {
  DirectIPCTransport,
  type IIPCChannel,
  IPCChannel,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignCommands } from '../../../foreign/wire/index.ts';
import { LooseThemeChanged, TestCommands, TestContract } from '../ipc/ipc.fixture.ts';
import { expectIPCError, RecordingLogger, rejectionOf } from '../ipc/ipc.helper.ts';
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
  LoggerFactory.reset();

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
const makeShop = (opts: {
  leaveAnswer?: boolean;
  gate?: Promise<void>;
  leaveDelay?: number;
  entryLeaveTimeout?: IDuration;
  appLeaveTimeout?: IDuration;
}) => {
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
          handler: async () => {
            await Bun.sleep(opts.leaveDelay ?? 0);

            return { isAllowed: opts.leaveAnswer };
          },
        });
      }
    },
  });
  const remotes = makeRemotes({
    providers: { shop: provider },
    gate: opts.gate,
    leaveTimeouts: opts.entryLeaveTimeout ? { shop: opts.entryLeaveTimeout } : undefined,
  });
  const handles: { current?: TShopHandle } = {};

  const Host = (props: {
    isShown: boolean;
    useOwn?: boolean;
    other?: TShopHandle;
  }): ReactElement => {
    const own = useShopChannel();

    handles.current = own;

    return (
      <ForeignHostContextProvider
        remotes={remotes}
        ipc={new IPCServer()}
        leaveTimeout={opts.appLeaveTimeout}
      >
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

  test('a listener registered before the mount hears the events after it, and not one with wrong data', async () => {
    const remoteChannels: IIPCChannel[] = [];
    const heard: string[] = [];
    const refused: Array<string | undefined> = [];
    const server = new IPCServer({
      onError: ({ event }) => {
        refused.push(event);
      },
    });

    const Listener = (): ReactElement => {
      const handle = useShopChannel();

      useEffect(() => {
        return handle.listen({
          configs: TestContract.events.THEME_CHANGED,
          handler: (opts) => {
            heard.push(opts.req.valid('data').mode);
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
          ipc={server}
        >
          <ForeignOutlet remote="shop" basePath="/" channel={handle} />
        </ForeignHostContextProvider>
      );
    };

    await show({ element: <Listener /> });
    await settle();
    await settle();

    remoteChannels[0]?.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    remoteChannels[0]?.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await settle();
    await settle();

    expect(heard).toEqual(['dark']);
    expect(refused).toEqual([TestContract.events.THEME_CHANGED.event]);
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

const recordLogs = (): RecordingLogger => {
  const logger = new RecordingLogger();

  LoggerFactory.use({
    provider: {
      get: () => {
        return logger;
      },
    },
  });

  return logger;
};

const warningsOf = (logger: RecordingLogger): string[] => {
  return logger.lines
    .filter((line) => {
      return line.level === LogLevels.WARN;
    })
    .map((line) => {
      return line.message;
    });
};

describe('ForeignChannelHook misuse and identity', () => {
  test('the host handle explains a closed channel in the words of the host', async () => {
    const { Host, handles } = makeShop({});

    await show({ element: <Host isShown={false} /> });

    const error = await rejectionOf({
      task: tokenOf(handles.current),
    });

    expect(error).toMatchObject({ message: expect.stringContaining('no remote is mounted') });
  });

  test('two outlets on one handle log a warning', async () => {
    const logger = recordLogs();
    const { provider } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const Two = (): ReactElement => {
      const handle = useShopChannel();

      return (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="shop" basePath="/a" channel={handle} />
          <ForeignOutlet remote="shop" basePath="/b" channel={handle} />
        </ForeignHostContextProvider>
      );
    };

    await show({ element: <Two /> });
    await settle();
    await settle();

    expect(
      warningsOf(logger).some((line) => {
        return line.includes('two outlets');
      }),
    ).toBe(true);
  });

  test('the second outlet on a handle does not take it from the first', async () => {
    recordLogs();

    const named = (token: string) => {
      return makeProvider({
        onRender: (options) => {
          options.ipc?.handle({
            command: TestCommands.GET_TOKEN,
            handler: () => {
              return { token };
            },
          });
        },
      }).provider;
    };

    const remotes = makeRemotes({ providers: { first: named('first'), second: named('second') } });
    const handles: { current?: TShopHandle } = {};

    const Two = (props: { hasSecond: boolean }): ReactElement => {
      const handle = useShopChannel();

      handles.current = handle;

      return (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="first" basePath="/a" channel={handle} />
          {props.hasSecond ? (
            <ForeignOutlet remote="second" basePath="/b" channel={handle} />
          ) : null}
        </ForeignHostContextProvider>
      );
    };

    const root = await show({ element: <Two hasSecond={false} /> });

    await settle();
    await settle();
    await act(async () => {
      root.render(<Two hasSecond />);
    });
    await settle();
    await settle();
    await act(async () => {
      root.render(<Two hasSecond={false} />);
    });
    await settle();
    await settle();

    const result2 = await tokenOf(handles.current);
    expect(result2).toEqual({ token: 'first' });
  });

  test('a basePath change empties the handle before the old remote is destroyed', async () => {
    const release = Promise.withResolvers<void>();
    const { provider } = makeProvider({
      onRender: (options) => {
        options.ipc?.handle({
          command: TestCommands.GET_TOKEN,
          handler: () => {
            return { token: 'shop-token' };
          },
        });
      },
    });
    const slow = {
      ...provider,
      destroy: async (opts: Parameters<typeof provider.destroy>[0]) => {
        await release.promise;
        await provider.destroy(opts);
      },
    };
    const remotes = makeRemotes({ providers: { shop: slow } });
    const handles: { current?: TShopHandle } = {};

    const Moving = (props: { basePath: string }): ReactElement => {
      const handle = useShopChannel();

      handles.current = handle;

      return (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="shop" basePath={props.basePath} channel={handle} />
        </ForeignHostContextProvider>
      );
    };

    const root = await show({ element: <Moving basePath="/a" /> });

    await settle();
    await settle();
    const result3 = await tokenOf(handles.current);
    expect(result3).toEqual({ token: 'shop-token' });

    await act(async () => {
      root.render(<Moving basePath="/b" />);
    });
    await settle();

    await expectIPCError({
      task: tokenOf(handles.current),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });

    release.resolve();
    await settle();
  });

  test('a tenant change reaches the new remote, keeps the listener and logs no warning', async () => {
    const logger = recordLogs();
    const heard: string[] = [];
    const channels: IIPCChannel[] = [];
    const { provider } = makeProvider({
      onRender: (options) => {
        if (!options.ipc) {
          return;
        }

        channels.push(options.ipc);
        options.ipc.handle({
          command: TestCommands.GET_TOKEN,
          handler: () => {
            return { token: `token-${channels.length}` };
          },
        });
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const handles: { current?: TShopHandle } = {};

    const Tenant = (props: { tenantId: string }): ReactElement => {
      const handle = useShopChannel();

      handles.current = handle;
      useEffect(() => {
        return handle.listen({
          configs: TestContract.events.THEME_CHANGED,
          handler: (opts) => {
            heard.push(opts.req.valid('data').mode);
          },
        });
      }, [handle]);

      return (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet
            remote="shop"
            basePath="/"
            identity={{ tenantId: props.tenantId }}
            channel={handle}
          />
        </ForeignHostContextProvider>
      );
    };

    const root = await show({ element: <Tenant tenantId="a" /> });

    await settle();
    await settle();
    await act(async () => {
      root.render(<Tenant tenantId="b" />);
    });
    await settle();
    await settle();

    expect(channels).toHaveLength(2);
    const result = await tokenOf(handles.current);
    expect(result).toEqual({ token: 'token-2' });

    channels[1]?.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await settle();

    expect(heard).toEqual(['dark']);
    expect(warningsOf(logger)).toEqual([]);
  });

  test('a channel prop that no hook made logs a warning', async () => {
    const logger = recordLogs();
    const { provider } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const Copy = (): ReactElement => {
      const handle = useShopChannel();

      return (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="shop" basePath="/" channel={{ ...handle }} />
        </ForeignHostContextProvider>
      );
    };

    await show({ element: <Copy /> });
    await settle();

    expect(
      warningsOf(logger).some((line) => {
        return line.includes('not a handle');
      }),
    ).toBe(true);
  });
});

describe('ForeignChannelLinks leaveTimeout', () => {
  const link = (): IChannelLink => {
    return { set: () => {}, owner: undefined };
  };

  const live = (): IIPCChannel => {
    const { parent } = DirectIPCTransport.pair();

    return new IPCChannel({ remote: 'shop', transport: parent });
  };

  test('is set with the channel, kept when a second outlet is refused, and cleared on detach', () => {
    const target = link();
    const first = live();
    const second = live();
    const wait: IDuration = { value: 5, unit: 'second' };

    ForeignChannelLinks.attach({ link: target, channel: first, leaveTimeout: wait });
    ForeignChannelLinks.attach({
      link: target,
      channel: second,
      leaveTimeout: { value: 9, unit: 'second' },
    });

    expect(target.leaveTimeout).toEqual(wait);

    ForeignChannelLinks.detach({ link: target, channel: second });

    expect(target.leaveTimeout).toEqual(wait);

    ForeignChannelLinks.detach({ link: target, channel: first });

    expect(target.leaveTimeout).toBeUndefined();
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

  test('waits as long as the app says, the remote entry beats it, and a call beats both', async () => {
    const ms = (value: number): IDuration => {
      return { value, unit: 'millisecond' };
    };

    const slow = { leaveAnswer: false, leaveDelay: 150 };
    const cases = [
      { shop: { ...slow, appLeaveTimeout: ms(20) }, call: undefined, isAllowed: true },
      {
        shop: { ...slow, appLeaveTimeout: ms(20), entryLeaveTimeout: ms(1000) },
        call: undefined,
        isAllowed: false,
      },
      {
        shop: { ...slow, appLeaveTimeout: ms(1000), entryLeaveTimeout: ms(20) },
        call: undefined,
        isAllowed: true,
      },
      {
        shop: { ...slow, appLeaveTimeout: ms(20), entryLeaveTimeout: ms(20) },
        call: ms(1000),
        isAllowed: false,
      },
    ];

    for (const item of cases) {
      const { Host, handles } = makeShop(item.shop);

      await show({ element: <Host isShown /> });
      await settle();
      await settle();

      const answer = await handles.current?.checkLeave(
        item.call ? { timeout: item.call } : undefined,
      );

      expect(answer).toEqual({ isAllowed: item.isAllowed });
    }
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
