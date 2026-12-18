import type { TCPSocketListener } from 'bun';
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  DefaultAuthService,
  DefaultNetworkRequestService,
  LocalStorageKeys,
  NETWORK_TIMEOUT_CODE,
} from '@venizia/ardor-kernel';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { HTTP } from '@venizia/ignis-helpers/common';
import { ApplicationError, Container, getError } from '@venizia/ignis-inversion';
import { DefaultAuthProvider } from '#src/auth/provider';
import { DefaultRestDataProvider } from '#src/data/rest.provider';

const info = { name: 'ardor-admin-test', version: '1.0.0', description: 'x' };
const noAuth = { regex: /./ };

let slow: ReturnType<typeof Bun.serve>;
let cut: TCPSocketListener<undefined>;
let deadURL = '';

beforeAll(async () => {
  slow = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async () => {
      await Bun.sleep(500);

      return Response.json([]);
    },
  });
  // The headers promise more body than is sent, then the connection closes.
  cut = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: (socket) => {
        socket.write(
          'HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n{"a":',
        );
        socket.end();
      },
    },
  });
  const dead = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => {
      return new Response();
    },
  });
  deadURL = `http://127.0.0.1:${dead.port}`;
  await dead.stop(true);
});

afterAll(async () => {
  cut.stop(true);
  await slow.stop(true);
});

beforeEach(() => {
  localStorage.clear();
});

const create = (url: string = deadURL) => {
  return new DefaultRestDataProvider({ url, noAuth }, info);
};

const send = (opts: { provider?: DefaultRestDataProvider; signal?: AbortSignal }) => {
  const { provider = create(), signal } = opts;

  return RejectionUtility.rejectionOf({
    task: provider.send({ resource: 'posts', params: { method: HTTP.Methods.GET, signal } }),
  });
};

const hidden = {
  message: 'ra.notification.http_error',
  statusCode: 500,
  normalized: { text: 'ra.notification.http_error', code: 'core.system_error', args: {} },
};

describe('a data provider request that gets no answer', () => {
  test('a server that is down: the generic message, the network error as cause', async () => {
    const error = await send({});

    expect(error).toMatchObject(hidden);
    expect(ApplicationError.isApplicationError(error)).toBe(true);
    expect(error instanceof Error ? error.cause : undefined).toBeInstanceOf(TypeError);
  });

  test('a react-admin method rejects the same way', async () => {
    const dataProvider = create().value(new Container());

    const error = await RejectionUtility.rejectionOf({
      task: dataProvider.getOne('posts', { id: 1 }),
    });

    expect(error).toMatchObject(hidden);
  });

  test('a connection that drops while the body is read', async () => {
    const error = await send({ provider: create(`http://127.0.0.1:${cut.port}`) });

    expect(error).toMatchObject(hidden);
    expect(error instanceof Error ? error.cause : undefined).toBeInstanceOf(TypeError);
  });

  test('a programming TypeError of the request path: the generic message, the error as cause', async () => {
    const provider = create();
    const bug = new TypeError('x is not a function');
    spyOn(provider.getNetworkService(), 'doRequest').mockRejectedValue(bug);

    const error = await send({ provider });

    expect(error).toMatchObject(hidden);
    expect(error instanceof Error ? error.cause : undefined).toBe(bug);
  });

  test('an Error that is no TypeError is not mapped', async () => {
    const provider = create();
    const failure = new SyntaxError('Unexpected end of JSON input');
    spyOn(provider.getNetworkService(), 'doRequest').mockRejectedValue(failure);

    const error = await send({ provider });

    expect(error).toBe(failure);
  });

  test('a TypeError that is the abort reason of the caller is kept', async () => {
    const reason = new TypeError('left the page');
    const controller = new AbortController();
    setTimeout(() => {
      return controller.abort(reason);
    }, 20);

    const error = await send({
      provider: create(`http://127.0.0.1:${slow.port}`),
      signal: controller.signal,
    });

    expect(error).toBe(reason);
  });

  test('an abort keeps its AbortError', async () => {
    const controller = new AbortController();
    setTimeout(() => {
      return controller.abort();
    }, 20);

    const error = await send({
      provider: create(`http://127.0.0.1:${slow.port}`),
      signal: controller.signal,
    });

    expect(error).toBe(controller.signal.reason);
  });

  test("the provider's own timeout is still a 504", async () => {
    const provider = new DefaultRestDataProvider(
      {
        url: `http://127.0.0.1:${slow.port}`,
        noAuth,
        timeout: { use: true, milliseconds: 20 },
      },
      info,
    );

    const error = await send({ provider });

    expect(error).toMatchObject({
      message: 'ra.notification.http_error',
      statusCode: 504,
      normalized: { code: NETWORK_TIMEOUT_CODE },
    });
  });
});

describe('the session after a network error', () => {
  const signIn = () => {
    localStorage.setItem(
      LocalStorageKeys.KEY_AUTH_TOKEN,
      JSON.stringify({ value: 'jwt', type: 'Bearer' }),
    );
    localStorage.setItem(LocalStorageKeys.KEY_AUTH_IDENTITY, JSON.stringify({ userId: 7 }));
  };

  test('checkError resolves and keeps the session', async () => {
    signIn();
    const authService = new DefaultAuthService();
    const authProvider = new DefaultAuthProvider(
      create().value(new Container()),
      { use: false },
      authService,
    );
    const error = await send({});

    expect(error).toMatchObject(hidden);
    await authProvider.checkError(error);
    authProvider.dispose();

    expect(authService.getAuth()?.value).toBe('jwt');
  });

  test('refresh() against a server that is down answers false and keeps the token', async () => {
    signIn();
    const authService = new DefaultAuthService();
    const service = new DefaultNetworkRequestService({
      name: 'unreachable',
      baseURL: deadURL,
      authRecovery: { refreshTokenPath: 'auth/refresh' },
      authService,
    });

    const isRefreshed = await service.refresh();

    expect(isRefreshed).toBe(false);
    expect(authService.getAuth()?.value).toBe('jwt');
  });

  test('a request that fails for another reason than the network is not mapped', async () => {
    const provider = create();
    const failure = getError({ statusCode: 401, message: 'no token' });
    spyOn(provider.getNetworkService(), 'doRequest').mockRejectedValue(failure);

    const error = await send({ provider });

    expect(error).toBe(failure);
  });
});
