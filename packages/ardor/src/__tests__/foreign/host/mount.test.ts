import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';
import {
  type IIPCChannel,
  type IIPCHandlerSource,
  type IIPCServer,
  IPCChannelStatuses,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignMount } from '../../../foreign/host/mount.ts';
import { ForeignErrorCodes } from '../../../foreign/wire/index.ts';
import { flush, rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const makeServer = (): IIPCServer => {
  const source: IIPCHandlerSource = {
    commands: new Map([
      [
        'ping',
        {
          command: 'ping',
          handler: ({ remote }) => {
            return { pong: remote };
          },
        },
      ],
    ]),
    events: new Map(),
  };

  return new IPCServer({ sources: [source] });
};

describe('ForeignMount', () => {
  test('renders with dom and basename', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const container = document.createElement('div');

    await ForeignMount.mount({
      remotes,
      remote: 'shop',
      expose: 'app',
      container,
      basePath: '/shop',
      props: { theme: 'dark' },
    });

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0]).toMatchObject({
      dom: container,
      basename: '/shop',
      moduleName: 'app',
      theme: 'dark',
    });
    expect(render.mock.calls[0]?.[0].ipc).toBeUndefined();
  });

  test('gives the remote a channel that reaches the host server', async () => {
    let child: IIPCChannel | undefined;
    const { provider } = makeProvider({
      onRender: (options) => {
        child = options.ipc;
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const server = makeServer();

    await ForeignMount.mount({
      remotes,
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: server,
    });

    const answer = await child?.invoke({ command: 'ping' });

    expect(answer).toEqual({ pong: 'shop' });
    expect(child?.remote).toBe('host');
  });

  test('a different contract version rejects with 409 and never renders', async () => {
    const { provider, render } = makeProvider({ contractVersion: '1' });
    const remotes = makeRemotes({
      providers: { shop: provider },
      contractVersions: { shop: '2' },
    });

    const error = await rejectionOf({
      task: ForeignMount.mount({
        remotes,
        remote: 'shop',
        container: document.createElement('div'),
        basePath: '/',
        ipc: makeServer(),
      }),
    });

    expect(error).toMatchObject({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      normalized: { code: ForeignErrorCodes.CONTRACT_MISMATCH },
    });
    expect(render).not.toHaveBeenCalled();
  });

  test('equal versions mount', async () => {
    const { provider, render } = makeProvider({ contractVersion: '2' });
    const remotes = makeRemotes({
      providers: { shop: provider },
      contractVersions: { shop: '2' },
    });

    await ForeignMount.mount({
      remotes,
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
    });

    expect(render).toHaveBeenCalledTimes(1);
  });

  test('destroy destroys the remote and closes both channel ends', async () => {
    let child: IIPCChannel | undefined;
    const { provider, destroy } = makeProvider({
      onRender: (options) => {
        child = options.ipc;
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const server = makeServer();
    const container = document.createElement('div');

    const mounted = await ForeignMount.mount({
      remotes,
      remote: 'shop',
      container,
      basePath: '/',
      ipc: server,
    });

    await mounted.destroy();
    await flush();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(destroy.mock.calls[0]?.[0].dom).toBe(container);
    expect(
      server.channels.filter((channel) => {
        return channel.remote === 'shop';
      }),
    ).toHaveLength(0);
    expect(child?.status).toBe(IPCChannelStatuses.CLOSED);
  });

  test('destroy twice is safe', async () => {
    const { provider, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const mounted = await ForeignMount.mount({
      remotes,
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: makeServer(),
    });

    await mounted.destroy();
    await mounted.destroy();

    expect(destroy).toHaveBeenCalledTimes(1);
  });

  test('a failing render closes the channel, destroys the remote and rethrows', async () => {
    const failure = new Error('render broke');
    let child: IIPCChannel | undefined;
    const { provider, destroy } = makeProvider({ renderError: failure });
    const original = provider.render;

    provider.render = (options) => {
      child = options.ipc;

      return original(options);
    };

    const remotes = makeRemotes({ providers: { shop: provider } });
    const server = makeServer();

    const error = await rejectionOf({
      task: ForeignMount.mount({
        remotes,
        remote: 'shop',
        container: document.createElement('div'),
        basePath: '/',
        ipc: server,
      }),
    });

    expect(error).toBe(failure);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(
      server.channels.filter((channel) => {
        return channel.remote === 'shop';
      }),
    ).toHaveLength(0);
    expect(child?.status).toBe(IPCChannelStatuses.CLOSED);
  });
});
