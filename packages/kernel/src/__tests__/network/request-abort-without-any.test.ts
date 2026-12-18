import { HTTP } from '@venizia/ignis-helpers/common';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import { RejectionUtility } from '@venizia/dev-configs/testing';
import { ApplicationError } from '@venizia/ignis-inversion';

import { DefaultNetworkRequestService, NETWORK_TIMEOUT_CODE } from '#src/network/request.service';
import { RequestTypes, type TRequestTimeoutOptions } from '#src/common/index';

const SLOW_MS = 400;

const nameOf = (error: unknown): string | undefined => {
  return error instanceof Error || error instanceof DOMException ? error.name : undefined;
};

const codeOf = (error: unknown): string | undefined => {
  return ApplicationError.isApplicationError(error) ? error.normalized.code : undefined;
};

describe('DefaultNetworkRequestService, abort and timeout where AbortSignal.any is missing', () => {
  const original = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
  let server: ReturnType<typeof Bun.serve>;
  let baseURL = '';

  beforeAll(() => {
    Reflect.deleteProperty(AbortSignal, 'any');
    server = Bun.serve({
      port: 0,
      fetch: async (): Promise<Response> => {
        await Bun.sleep(SLOW_MS);

        return Response.json({ data: 'slow' });
      },
    });
    baseURL = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    if (original) {
      Object.defineProperty(AbortSignal, 'any', original);
    }

    await server.stop(true);
  });

  afterEach(() => {
    expect(Reflect.has(AbortSignal, 'any')).toBe(false);
  });

  const get = (opts: { timeout?: TRequestTimeoutOptions; signal?: AbortSignal }) => {
    const service = new DefaultNetworkRequestService({
      name: 'abort-without-any-test',
      baseURL,
      timeout: opts.timeout,
    });

    return service.doRequest({
      paths: ['slow'],
      method: HTTP.Methods.GET,
      type: RequestTypes.GET_ONE,
      headers: {},
      signal: opts.signal,
    });
  };

  test('the runtime has no AbortSignal.any', () => {
    expect(Reflect.has(AbortSignal, 'any')).toBe(false);
  });

  test('a user abort with a timeout on rejects with the abort, not the timeout code', async () => {
    const controller = new AbortController();
    const startedAt = performance.now();
    setTimeout(() => {
      return controller.abort();
    }, 20);

    const error = await RejectionUtility.rejectionOf({
      task: get({ timeout: { use: true, milliseconds: 200 }, signal: controller.signal }),
    });

    expect(nameOf(error)).toBe('AbortError');
    expect(error).toBe(controller.signal.reason);
    expect(codeOf(error)).not.toBe(NETWORK_TIMEOUT_CODE);
    expect(performance.now() - startedAt).toBeLessThan(SLOW_MS / 2);
  });

  test('a timeout with a signal that never aborts rejects with the 504', async () => {
    const controller = new AbortController();

    const error = await RejectionUtility.rejectionOf({
      task: get({ timeout: { use: true, milliseconds: 50 }, signal: controller.signal }),
    });

    expect(codeOf(error)).toBe(NETWORK_TIMEOUT_CODE);
    expect(ApplicationError.isApplicationError(error) ? error.statusCode : undefined).toBe(504);
  });

  test('a signal aborted before the call, with a timeout on, rejects with the abort', async () => {
    const controller = new AbortController();
    controller.abort();

    const error = await RejectionUtility.rejectionOf({
      task: get({ timeout: { use: true, milliseconds: 200 }, signal: controller.signal }),
    });

    expect(nameOf(error)).toBe('AbortError');
    expect(error).toBe(controller.signal.reason);
  });

  test('a signal alone and a timeout alone still work', async () => {
    const controller = new AbortController();
    setTimeout(() => {
      return controller.abort();
    }, 20);

    const aborted = await RejectionUtility.rejectionOf({
      task: get({ signal: controller.signal }),
    });
    const timedOut = await RejectionUtility.rejectionOf({
      task: get({ timeout: { use: true, milliseconds: 50 } }),
    });

    expect(nameOf(aborted)).toBe('AbortError');
    expect(codeOf(timedOut)).toBe(NETWORK_TIMEOUT_CODE);
  });
});
