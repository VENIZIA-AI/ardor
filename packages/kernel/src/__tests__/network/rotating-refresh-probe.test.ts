import { DefaultAuthService } from '#src/auth/service';
import { RequestTypes } from '#src/common/index';
import { DefaultNetworkRequestService } from '#src/network/request.service';
import { FakeStorage } from '#src/testing/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

const REFRESH_PATH = '/auth/refresh';

/** Probe: two applications of one application id, one rotating refresh server that refuses the old token. */
describe('probe: two applications refresh at the same moment', () => {
  let server: ReturnType<typeof Bun.serve>;
  let baseURL = '';
  let delay = 0;
  let valid = 'expired';
  let refreshCredential = 't0';
  let issued = 0;
  const refreshCalls: Array<{ bearer: string | null; ok: boolean }> = [];

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      fetch: async (req: Request): Promise<Response> => {
        const url = new URL(req.url);
        const bearer = req.headers.get('authorization');

        if (url.pathname === REFRESH_PATH) {
          // The credential check is made on arrival; the slow first answer lets the refusal of the second come back first.
          const ok = bearer === 'Bearer ' + refreshCredential;

          refreshCalls.push({ bearer, ok });

          if (!ok) {
            return Response.json({ error: 'the refresh credential was used already' }, { status: 401 });
          }

          issued += 1;

          const rotated = 'rotated-' + issued;

          valid = rotated;
          refreshCredential = rotated;
          await Bun.sleep(delay);

          return Response.json({ token: { value: rotated, type: 'Bearer' } });
        }

        return bearer === 'Bearer ' + valid
          ? Response.json({ data: 'ok' })
          : Response.json({ error: 'expired' }, { status: 401 });
      },
    });
    baseURL = 'http://127.0.0.1:' + server.port;
  });

  afterAll(async () => {
    await server.stop(true);
  });

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new FakeStorage(),
      configurable: true,
      writable: true,
    });
    refreshCalls.length = 0;
    valid = 'expired';
    refreshCredential = 't0';
    issued = 0;
  });

  const authServiceOf = () => {
    return new DefaultAuthService({ name: 'a', version: '1', description: '', id: 'shared' });
  };

  const requestServiceOf = (authService: DefaultAuthService) => {
    return new DefaultNetworkRequestService({
      name: 'probe',
      baseURL,
      authRecovery: { refreshTokenPath: REFRESH_PATH },
      authService,
    });
  };

  const get = (service: DefaultNetworkRequestService) => {
    return service.doRequest({
      paths: ['guarded'],
      method: HTTP.Methods.GET,
      type: RequestTypes.GET_ONE,
      headers: service.getRequestHeader({ resource: 'guarded' }),
    });
  };

  const settle = async (tasks: Array<Promise<unknown>>) => {
    return (await Promise.allSettled(tasks)).map((entry) => {
      return entry.status === 'fulfilled' ? 'ok' : 'rejected';
    });
  };

  const signIn = (authService: DefaultAuthService) => {
    authService.saveAuth({ userId: 7, token: { value: 't0', type: 'Bearer' }, roles: [] });
  };

  for (const refreshDelay of [0, 40]) {
    test('Q4 two applications, each with its own services, refresh delay ' + refreshDelay + ' ms', async () => {
      delay = refreshDelay;

      const authA = authServiceOf();
      const authB = authServiceOf();

      signIn(authA);

      const outcomes = await settle([get(requestServiceOf(authA)), get(requestServiceOf(authB))]);

      // eslint-disable-next-line no-console
      console.log(
        'PROBE-Q4 two-apps delay=' + refreshDelay,
        JSON.stringify({ outcomes, refreshCalls, signedIn: authA.getAuth()?.value ?? null }),
      );
      expect(refreshCalls.length).toBeGreaterThanOrEqual(1);
    });
  }

  test('Q4 the remote takes the host request service: one refresh helper', async () => {
    delay = 40;

    const authA = authServiceOf();

    signIn(authA);

    const shared = requestServiceOf(authA);
    const outcomes = await settle([get(shared), get(shared)]);

    // eslint-disable-next-line no-console
    console.log(
      'PROBE-Q4 shared-request-service',
      JSON.stringify({ outcomes, refreshCalls, signedIn: authA.getAuth()?.value ?? null }),
    );
    expect(refreshCalls.length).toBe(1);
  });

  test('Q4 the remote takes only the host auth service, with a request service of its own', async () => {
    delay = 40;

    const authA = authServiceOf();

    signIn(authA);

    const outcomes = await settle([
      get(requestServiceOf(authA)),
      get(requestServiceOf(authA)),
    ]);

    // eslint-disable-next-line no-console
    console.log(
      'PROBE-Q4 shared-auth-service-only',
      JSON.stringify({ outcomes, refreshCalls, signedIn: authA.getAuth()?.value ?? null }),
    );
    expect(refreshCalls.length).toBeGreaterThanOrEqual(1);
  });
});
