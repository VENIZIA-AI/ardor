import { DurationUnits, HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignMount } from '../../../foreign/host/mount/mount.ts';
import {
  type IIPCChannel,
  type IIPCHandlerSource,
  type IIPCServer,
  IPCChannelStatuses,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignErrorCodes } from '../../../foreign/wire/index.ts';
import { expectIPCError, flush, rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { described, makeProvider, makeRemotes } from '../support/mount.helper.ts';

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
          handler: ({ req }) => {
            const remote = req.from;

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
      container,
      basePath: '/shop',
      props: { theme: 'dark' },
    });

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0]).toMatchObject({
      dom: container,
      basename: '/shop',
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

  test('the remote end names itself by its list name: the host calls it and the handler sees `to`', async () => {
    const seen: string[] = [];
    let child: IIPCChannel | undefined;
    const { provider } = makeProvider({
      onRender: (options) => {
        child = options.ipc;
        child?.handle({
          command: 'whoami',
          handler: ({ req }) => {
            seen.push(req.to, req.from);

            return true;
          },
        });
      },
    });
    const server = makeServer();

    await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: server,
    });
    await server.channels[0]?.invoke({ command: 'whoami' });

    expect(seen).toEqual(['shop', 'host']);
  });

  test('a different contract version rejects with 409 and never renders', async () => {
    const { provider, render } = makeProvider({ contract: described('1') });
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
    const { provider, render } = makeProvider({ contract: described('2') });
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

const ms = (value: number): IDuration => {
  return { unit: DurationUnits.MILLISECOND, value };
};

const never = (): Promise<unknown> => {
  return new Promise(() => {});
};

/** Mounts `shop` with a server that never answers `hang`, and a remote end that never answers it either. */
const mountHanging = async (opts: { app?: IDuration; entry?: IDuration }) => {
  let child: IIPCChannel | undefined;
  const { provider } = makeProvider({
    onRender: (options) => {
      child = options.ipc;
      child?.handle({ command: 'hang', handler: never });
    },
  });
  const source: IIPCHandlerSource = {
    commands: new Map([['hang', { command: 'hang', handler: never }]]),
    events: new Map(),
  };
  const server = new IPCServer({ sources: [source], timeout: opts.app });
  const remotes = makeRemotes({
    providers: { shop: provider },
    timeouts: opts.entry ? { shop: opts.entry } : undefined,
  });

  const mounted = await ForeignMount.mount({
    remotes,
    remote: 'shop',
    container: document.createElement('div'),
    basePath: '/',
    ipc: server,
  });
  const parent = server.channels.find((channel) => {
    return channel.remote === 'shop';
  });

  if (!child || !parent) {
    throw new Error('the mount opened no channel');
  }

  return { child, parent, mounted };
};

const timeOf = async (opts: { task: Promise<unknown> }): Promise<number> => {
  const started = performance.now();

  await expectIPCError({
    task: opts.task,
    statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
    code: IPCErrorCodes.TIMEOUT,
  });

  return performance.now() - started;
};

describe('ForeignMount timeout of a remote entry', () => {
  test('the entry timeout gives the remote 504 at the entry value', async () => {
    const { child, mounted } = await mountHanging({ entry: ms(30) });

    const elapsed = await timeOf({ task: child.invoke({ command: 'hang' }) });

    expect(elapsed).toBeGreaterThanOrEqual(25);
    expect(elapsed).toBeLessThan(1000);
    await mounted.destroy();
  });

  test('a call timeout beats the entry timeout', async () => {
    const { child, parent, mounted } = await mountHanging({ entry: ms(20) });

    const fromRemote = await timeOf({
      task: child.invoke({ command: 'hang', timeout: ms(80) }),
    });
    const fromHost = await timeOf({
      task: parent.invoke({ command: 'hang', timeout: ms(80) }),
    });

    expect(fromRemote).toBeGreaterThanOrEqual(70);
    expect(fromHost).toBeGreaterThanOrEqual(70);
    await mounted.destroy();
  });

  test('the entry timeout beats the app timeout on the host end', async () => {
    const { parent, mounted } = await mountHanging({ app: ms(20), entry: ms(80) });

    const elapsed = await timeOf({ task: parent.invoke({ command: 'hang' }) });

    expect(elapsed).toBeGreaterThanOrEqual(70);
    expect(elapsed).toBeLessThan(1000);
    await mounted.destroy();
  });

  test('the entry timeout beats the app timeout on the remote end', async () => {
    const { child, mounted } = await mountHanging({ app: ms(20), entry: ms(80) });

    const elapsed = await timeOf({ task: child.invoke({ command: 'hang' }) });

    expect(elapsed).toBeGreaterThanOrEqual(70);
    expect(elapsed).toBeLessThan(1000);
    await mounted.destroy();
  });

  test('a signal still aborts a call while an entry timeout is set', async () => {
    const { child, mounted } = await mountHanging({ entry: ms(500) });
    const controller = new AbortController();

    setTimeout(() => {
      controller.abort();
    }, 20);

    const started = performance.now();

    await expectIPCError({
      task: child.invoke({ command: 'hang', signal: controller.signal }),
      statusCode: 499,
      code: IPCErrorCodes.CANCELLED,
    });

    expect(performance.now() - started).toBeLessThan(300);
    await mounted.destroy();
  });

  test('without an entry timeout the remote end takes the app timeout', async () => {
    const { child, mounted } = await mountHanging({ app: ms(30) });

    const elapsed = await timeOf({ task: child.invoke({ command: 'hang' }) });

    expect(elapsed).toBeGreaterThanOrEqual(25);
    expect(elapsed).toBeLessThan(1000);
    await mounted.destroy();
  });

  test('without an entry timeout the host end keeps the app timeout', async () => {
    const { parent, mounted } = await mountHanging({ app: ms(30) });

    const elapsed = await timeOf({ task: parent.invoke({ command: 'hang' }) });

    expect(elapsed).toBeGreaterThanOrEqual(25);
    expect(elapsed).toBeLessThan(1000);
    await mounted.destroy();
  });
});
