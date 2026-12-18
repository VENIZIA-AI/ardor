import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';
import { IPCChannelStatuses, IPCErrorCodes, IPCServer } from '../../../foreign/ipc/index.ts';
import { ForeignMount, type IForeignMounted } from '../../../foreign/host/mount/mount.ts';
import { TestCommands, type TestContract } from '../ipc/ipc.fixture.ts';
import { expectIPCError, flush } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

/** Mounts `shop`, whose end serves `greet` with `ipc.handle`, the way a remote without ARDOR does. */
const mountServing = (): Promise<IForeignMounted> => {
  const { provider } = makeProvider({
    onRender: (options) => {
      options.ipc?.handle({
        command: 'greet',
        handler: ({ remote, args }) => {
          return { remote, args };
        },
      });
    },
  });

  return ForeignMount.mount({
    remotes: makeRemotes({ providers: { shop: provider } }),
    remote: 'shop',
    container: document.createElement('div'),
    basePath: '/',
    ipc: new IPCServer(),
  });
};

describe('ForeignMount channel typed by a contract', () => {
  test('invoke is checked against the contract at compile time and runs unchecked', async () => {
    const { provider } = makeProvider({
      onRender: (options) => {
        options.ipc?.handle({
          command: TestCommands.PING,
          handler: () => {
            return true;
          },
        });
      },
    });
    const mounted = await ForeignMount.mount<typeof TestContract>({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: new IPCServer(),
    });

    const answer: boolean | undefined = await mounted.channel?.invoke({
      command: TestCommands.PING,
    });

    expect(answer).toBe(true);

    const refused = (): unknown[] => {
      return [
        // @ts-expect-error a command the contract does not define
        mounted.channel?.invoke({ command: 'nope' }),
        // @ts-expect-error GET_TOKEN takes args
        mounted.channel?.invoke({ command: TestCommands.GET_TOKEN }),
      ];
    };

    expect(typeof refused).toBe('function');
    await mounted.destroy();
  });
});

describe('ForeignMount channel', () => {
  test('the host invokes a command the remote serves with ipc.handle', async () => {
    const mounted = await mountServing();

    const answer = await mounted.channel?.invoke({ command: 'greet', args: { name: 'an' } });

    expect(mounted.channel?.remote).toBe('shop');
    expect(answer).toEqual({ remote: 'host', args: { name: 'an' } });
    await mounted.destroy();
  });

  test('a command the remote does not serve gives 501', async () => {
    const mounted = await mountServing();

    await expectIPCError({
      task: mounted.channel?.invoke({ command: 'missing' }) ?? Promise.resolve(),
      statusCode: HTTP.ResultCodes.RS_5.NotImplemented,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });
    await mounted.destroy();
  });

  test('a destroyed mount closes the channel and invoke gives 503', async () => {
    const mounted = await mountServing();

    await mounted.destroy();
    await flush();

    expect(mounted.channel?.status).toBe(IPCChannelStatuses.CLOSED);
    await expectIPCError({
      task: mounted.channel?.invoke({ command: 'greet' }) ?? Promise.resolve(),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('without a channel server the mount has no channel', async () => {
    const { provider } = makeProvider({});

    const mounted = await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
    });

    expect(mounted.channel).toBeUndefined();
    await mounted.destroy();
  });
});
