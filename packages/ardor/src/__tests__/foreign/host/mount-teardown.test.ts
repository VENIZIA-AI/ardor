import { afterAll, beforeAll, describe, test } from 'bun:test';

import { HTTP } from '@venizia/ignis-helpers/common';
import { IPCErrorCodes, IPCServer } from '../../../foreign/ipc/index.ts';
import { ForeignMount } from '../../../foreign/host/mount/mount.ts';
import { expectIPCError } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

describe('ForeignMount teardown', () => {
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
