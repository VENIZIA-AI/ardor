import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { IPCBindingKeys } from '@venizia/ardor';
import {
  ForeignMount,
  ForeignRemoteTypes,
  type IForeignMounted,
  type IForeignRemotesLike,
  type IIPCChannel,
  type IIPCServer,
} from '@venizia/ardor/host';

import { Application } from '#src/application';
import { ShellCommands, ShellContract, ShellEvents, ShellThemes } from '#src/contract';
import { INVENTORY_ENTRY } from '#src/remotes';

let server: IIPCServer;
let channel: IIPCChannel | undefined;
let mounted: IForeignMounted;

/** Stands in for the remote: its render keeps the channel the host hands it. */
const remotes: IForeignRemotesLike = {
  get: () => {
    return Promise.resolve({
      type: ForeignRemoteTypes.FEDERATION,
      name: 'inventory',
      entry: INVENTORY_ENTRY,
    });
  },
  load: () => {
    return Promise.resolve(() => {
      return {
        render: ({ ipc }) => {
          channel = ipc;
        },
        destroy: () => {
          channel = undefined;
        },
      };
    });
  },
};

beforeAll(async () => {
  const application = new Application();

  await application.start();
  server = application.get({ key: IPCBindingKeys.SERVER });

  const container = document.createElement('div');

  document.body.append(container);
  const result = await ForeignMount.mount({
    remotes,
    remote: 'inventory',
    container,
    basePath: '/inventory',
    ipc: server,
  });
  mounted = result;

  expect(channel).toBeDefined();
});

const remoteEnd = (): IIPCChannel => {
  if (!channel) {
    throw new Error('the remote end of the channel is missing: the mount failed');
  }

  return channel;
};

afterAll(async () => {
  await mounted.destroy();
});

describe('the shell over a direct channel', () => {
  test('the IPC controller answers GET_AUTH_TOKEN for the inventory remote', async () => {
    const result = await remoteEnd().invoke({ command: ShellCommands.GET_AUTH_TOKEN });

    expect(result).toEqual({ token: 'demo-token-for-inventory' });
  });

  test('a THEME_CHANGED broadcast reaches the remote end', async () => {
    const received = new Promise<unknown>((resolve) => {
      remoteEnd().listen({
        event: ShellEvents.THEME_CHANGED,
        handler: ({ data }) => {
          resolve(data);
        },
      });
    });

    server.broadcast({
      configs: ShellContract.events.THEME_CHANGED,
      data: { mode: ShellThemes.DARK },
    });

    const data = await received;

    expect(data).toEqual({ mode: ShellThemes.DARK });
  });
});
