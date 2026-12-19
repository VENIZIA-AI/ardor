import { HTTP, type THTTPMethod } from '@venizia/ignis-helpers/common';
import { BindingKey, getError } from '@venizia/ignis-inversion';

import type { INetworkResponse, TRequestType } from '@venizia/ardor';

/** What the provider hands to the transport, the contract of the custom-transport page. */
export interface ITransportRequest {
  type: TRequestType;
  method: THTTPMethod;
  paths: string[];
  query?: Record<string, unknown>;
  headers?: HeadersInit;
  body?: unknown;
  /** The abort signal of the call: react-admin aborts a read that a newer filter replaced. */
  signal?: AbortSignal;
}

export type TTransport = (opts: ITransportRequest) => Promise<INetworkResponse>;

/** A key for a value with no class: the transport function. */
export class TransportBindings {
  static readonly TRANSPORT = BindingKey.build<TTransport>({ key: 'ipc.transport' });
}

// --- the transport: what a desktop shell exposes instead of fetch (Tauri's `invoke`, a Worker
// port, an Electron bridge). One in-memory implementation is enough to show the seam.
const PRODUCTS = [
  { id: 1, name: 'Espresso', price: 30000 },
  { id: 2, name: 'Latte', price: 45000 },
  { id: 3, name: 'Cold brew', price: 50000 },
];

// `body` is `unknown`: read the one field this command needs.
const usernameOf = (body: unknown): string => {
  return typeof body === 'object' && body !== null && 'username' in body
    ? String(body.username)
    : '';
};

const isMethod = (opts: { method: THTTPMethod; expected: THTTPMethod }): boolean => {
  return opts.method.toLowerCase() === opts.expected;
};

const answer = (opts: ITransportRequest): INetworkResponse => {
  const [resource, id] = opts.paths;

  if (resource === 'products' && isMethod({ method: opts.method, expected: HTTP.Methods.GET })) {
    if (id === undefined) {
      return { data: PRODUCTS, total: PRODUCTS.length };
    }

    return {
      data: PRODUCTS.find((row) => {
        return String(row.id) === id;
      }),
    };
  }

  if (
    opts.paths.join('/') === 'auth/login' &&
    isMethod({ method: opts.method, expected: HTTP.Methods.POST })
  ) {
    return {
      data: { userId: 7, token: { value: `ipc-${usernameOf(opts.body)}`, type: 'Bearer' } },
    };
  }

  throw getError({
    statusCode: HTTP.ResultCodes.RS_4.NotFound,
    message: `[ipc] unknown command ${opts.method} ${opts.paths.join('/')}`,
  });
};

export const memoryTransport: TTransport = (opts) => {
  if (opts.signal?.aborted) {
    return Promise.reject(
      getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: '[ipc] the call was aborted',
      }),
    );
  }

  return new Promise((resolve) => {
    resolve(answer(opts));
  });
};
