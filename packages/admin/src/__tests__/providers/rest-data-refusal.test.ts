import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { FetchSchemaError } from '@venizia/ignis-helpers/core';
import { ApplicationError, Container, getError } from '@venizia/ignis-inversion';
import { DefaultRestDataProvider } from '@/providers/rest-data';
import { ServerErrorUtility } from '@/utilities/server-error';

interface IRefusal {
  status: number;
  text?: string;
  args?: Record<string, unknown>;
}

const refusals = new Map<string, IRefusal>([
  ['filled', { status: 400, text: 'Order %{orderId} invalid', args: { orderId: 7 } }],
  ['no-arguments', { status: 400, text: 'Order %{orderId} missing', args: {} }],
  ['no-sentence', { status: 404 }],
  ['masked', { status: 400, text: 'Key %{token} refused', args: { token: '[REDACTED]' } }],
  ['unavailable', { status: 503, text: 'Order %{orderId} delayed', args: { orderId: 7 } }],
]);

let server: ReturnType<typeof Bun.serve>;
let url = '';

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: (request) => {
      const refusal = refusals.get(new URL(request.url).pathname.split('/')[1] ?? '');
      const status = refusal?.status ?? 500;
      const normalized = refusal?.text
        ? { text: refusal.text, code: 'order.refused', args: refusal.args }
        : undefined;

      return Response.json({ statusCode: status, normalized }, { status });
    },
  });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.stop(true);
});

const getOne = (resource: string) => {
  const provider = new DefaultRestDataProvider(
    { url, noAuth: { regex: /./ } },
    { name: 'ardor-admin-test', version: '1.0.0', description: 'x' },
  ).value(new Container());

  return RejectionUtility.rejectionOf({ task: provider.getOne(resource, { id: 1 }) });
};

describe('the message of a refused data provider request', () => {
  test('holds the arguments of a 4xx; normalized keeps the template', async () => {
    const error = await getOne('filled');

    expect(error).toMatchObject({
      message: 'Order 7 invalid',
      statusCode: 400,
      normalized: {
        text: 'Order %{orderId} invalid',
        code: 'order.refused',
        args: { orderId: 7 },
      },
    });
  });

  test.each([
    ['no-arguments', 'Order %{orderId} missing'],
    ['no-sentence', 'HTTP 404'],
    ['masked', 'Key [REDACTED] refused'],
    ['unavailable', 'ra.notification.http_error'],
  ])('%s: %s', async (resource, message) => {
    const error = await getOne(resource);

    expect(error).toMatchObject({ message });
  });
});

describe('ServerErrorUtility.toDisplayed on a refusal', () => {
  const refusal = (args: Record<string, unknown>) => {
    return getError({ statusCode: 400, message: '%{first}', messageArgs: args });
  };

  test('answers the same error, and a second pass changes nothing', () => {
    // A value that itself looks like a placeholder is text, not a second template.
    const error = refusal({ first: '%{second}', second: 'never' });

    const once = ServerErrorUtility.toDisplayed({ error });
    expect(once).toBe(error);
    expect(error.message).toBe('%{second}');

    expect(ServerErrorUtility.toDisplayed({ error: once })).toBe(error);
    expect(error.message).toBe('%{second}');
  });

  test('a frozen error comes back as it is', () => {
    const error = Object.freeze(refusal({ first: 'x' }));

    expect(ServerErrorUtility.toDisplayed({ error })).toBe(error);
    expect(error.message).toBe('%{first}');
  });

  test('a read-only message stays', () => {
    const error = refusal({ first: 'x' });
    Object.defineProperty(error, 'message', { value: '%{first}', writable: false });

    expect(ServerErrorUtility.toDisplayed({ error })).toBe(error);
    expect(error.message).toBe('%{first}');
  });

  test('an error of a copy without toFilledText is filled too', () => {
    const error = refusal({ first: 'x' });
    Reflect.set(error, 'toFilledText', undefined);

    ServerErrorUtility.toDisplayed({ error });

    expect(error.message).toBe('x');
  });

  test('a message that is no longer the template is left alone', () => {
    const error = refusal({ first: 'x' });
    error.message = 'Written by the app %{first}';

    ServerErrorUtility.toDisplayed({ error });

    expect(error.message).toBe('Written by the app %{first}');
  });

  test('a response schema mismatch is left alone', () => {
    const error = new FetchSchemaError({ status: 200, url: '/posts/%{id}', issues: [] });
    const { message } = error;

    expect(ServerErrorUtility.toDisplayed({ error })).toBe(error);
    expect(error.message).toBe(message);
  });

  test('a 503 gives the generic message and keeps the template on its cause', () => {
    const error = getError({ statusCode: 503, message: '%{first}', messageArgs: { first: 'x' } });

    const shown = ServerErrorUtility.toDisplayed({ error });

    if (!ApplicationError.isApplicationError(shown)) {
      throw getError({ message: 'not an ApplicationError' });
    }

    expect(shown.message).toBe('ra.notification.http_error');
    expect(error.message).toBe('%{first}');
  });
});
