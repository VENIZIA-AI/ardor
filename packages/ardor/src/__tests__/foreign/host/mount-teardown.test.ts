import { HTTP } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignMount } from '../../../foreign/host/mount/mount.ts';
import { IPCErrorCodes, IPCServer } from '../../../foreign/ipc/index.ts';
import { expectIPCError, rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

describe('ForeignMount teardown', () => {
  test('empties the container on destroy, also when the remote forgot its cleanup', async () => {
    const provider = {
      render: (opts: { dom: HTMLElement }) => {
        opts.dom.append(document.createElement('span'));
      },
      destroy: () => {},
    };
    const container = document.createElement('div');
    const mounted = await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container,
      basePath: '/',
    });

    expect(container.childNodes.length).toBe(1);
    await mounted.destroy();
    expect(container.childNodes.length).toBe(0);
  });

  test('empties the container when the render failed after it drew', async () => {
    const provider = {
      render: (opts: { dom: HTMLElement }) => {
        opts.dom.append(document.createElement('span'));

        throw new Error('render failed');
      },
      destroy: () => {},
    };
    const container = document.createElement('div');

    await rejectionOf({
      task: ForeignMount.mount({
        remotes: makeRemotes({ providers: { shop: provider } }),
        remote: 'shop',
        container,
        basePath: '/',
      }),
    });
    expect(container.childNodes.length).toBe(0);
  });

  test('a call the remote never answers rejects with 503 when the mount is destroyed', async () => {
    const { provider } = makeProvider({
      onRender: (options) => {
        options.ipc?.handle({
          command: 'hang',
          handler: () => {
            return new Promise<never>(() => {});
          },
        });
      },
    });
    const mounted = await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: new IPCServer(),
    });

    const pending = mounted.channel?.invoke({ command: 'hang' });

    await mounted.destroy();

    await expectIPCError({
      task: pending ?? Promise.resolve(),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });
});
