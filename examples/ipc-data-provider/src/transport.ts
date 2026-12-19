import { HTTP } from '@venizia/ignis-helpers/common';
import { BindingKey, getError } from '@venizia/ignis-inversion';

import type { INetworkResponse } from '@venizia/ardor';

/** What the provider hands to the transport: the command (the resource path), its query and its data. */
export interface ITransportRequest {
  command: string;
  query?: Record<string, unknown>;
  data?: unknown;
}

export type TTransport = (opts: ITransportRequest) => Promise<INetworkResponse>;

/** A key for a value with no class: the transport function. */
export class TransportBindings {
  static readonly TRANSPORT = BindingKey.build<TTransport>({ key: 'ipc.transport' });
}

// --- the transport: what a desktop shell exposes instead of fetch (Tauri's `invoke`, a Worker
// port, an Electron bridge). One in-memory implementation is enough to show the seam.
type TCommand = (opts: ITransportRequest) => unknown;

// `data` is `unknown`: read the one field this command needs.
const usernameOf = (data: unknown): string => {
  return typeof data === 'object' && data !== null && 'username' in data
    ? String(data.username)
    : '';
};

const COMMANDS: Record<string, TCommand> = {
  products: (opts) => {
    const rows = [
      { id: 1, name: 'Espresso', price: 30000 },
      { id: 2, name: 'Latte', price: 45000 },
      { id: 3, name: 'Cold brew', price: 50000 },
    ];
    const id = opts.query?.id;

    return id === undefined
      ? rows
      : rows.find((row) => {
          return row.id === Number(id);
        });
  },
  'auth/login': (opts) => {
    return {
      userId: 7,
      token: { value: `ipc-${usernameOf(opts.data)}`, type: 'Bearer' },
    };
  },
};

export const memoryTransport: TTransport = (opts) => {
  const handler = COMMANDS[opts.command];

  if (!handler) {
    return Promise.reject(
      getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        message: `[ipc] unknown command ${opts.command}`,
      }),
    );
  }

  return Promise.resolve({ data: handler(opts) });
};
