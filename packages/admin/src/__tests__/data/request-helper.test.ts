import { HTTP } from '@venizia/ignis-helpers/common';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import {
  type IApplicationInfo,
  type INetworkResponse,
  type IResponseSchema,
  RequestTypes,
} from '@venizia/ardor-kernel';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { FetchSchemaError } from '@venizia/ignis-helpers/core';
import { Container, getError, ApplicationError } from '@venizia/ignis-inversion';
import type { RaRecord } from 'ra-core';
import type { IRestRequestOptions } from '#src/common/index';
import { CountRestDataProvider } from '#src/data/count-rest.provider';
import { DefaultRestDataProvider } from '#src/data/rest.provider';

interface IRecorded {
  method: string;
  pathname: string;
  query: Record<string, string>;
  headers: Headers;
  body: unknown;
}

class ExposedProvider extends DefaultRestDataProvider {
  public override request<TResult>(
    opts: IRestRequestOptions & { schema: IResponseSchema<TResult> },
  ): Promise<INetworkResponse<TResult>>;
  /** As above with no schema: the data is unknown. */
  public override request(
    opts: IRestRequestOptions & { schema?: IResponseSchema },
  ): Promise<INetworkResponse>;
  public override request(
    opts: IRestRequestOptions & { schema?: IResponseSchema },
  ): Promise<INetworkResponse> {
    return super.request(opts);
  }

  public override requestList<TRecord extends RaRecord = RaRecord>(
    opts: Parameters<DefaultRestDataProvider['requestList']>[0],
  ) {
    return super.requestList<TRecord>(opts);
  }
}

const info: IApplicationInfo = { name: 'ardor-admin-test', version: '1.0.0', description: 'x' };

let server: ReturnType<typeof Bun.serve>;
let baseURL = '';
const recorded: IRecorded[] = [];

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const url = new URL(req.url);
      let text = '';

      if (req.method !== 'GET') {
        const result = await req.text();
        text = result;
      }

      recorded.push({
        method: req.method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body: text ? JSON.parse(text) : undefined,
      });

      const isBroken = url.pathname.startsWith('/broken');

      if (isBroken || url.pathname === '/invalid') {
        const statusCode = isBroken ? 500 : 422;

        return Response.json(
          {
            error: {
              statusCode,
              message: 'The server text',
              normalized: { code: 'app.failed', text: 'The server text', args: { name: 'x' } },
              requestId: 'req-1',
            },
          },
          { status: statusCode },
        );
      }

      if (url.pathname === '/posts/count') {
        return Response.json({ count: 7 });
      }

      if (req.method === 'GET' && req.headers.has('x-request-extra')) {
        return Response.json(
          { data: [{ id: 1 }], extra: { facets: { open: 3 } } },
          { headers: { 'x-response-extra': 'facets' } },
        );
      }

      return Response.json(req.method === 'GET' ? [{ id: 1 }] : { ok: true });
    },
  });
  baseURL = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.stop(true);
});

afterEach(() => {
  recorded.length = 0;
});

const create = () => {
  return new ExposedProvider({ url: baseURL, noAuth: { regex: /./ } }, info);
};

describe('request', () => {
  test('sends the method, the path, the query and the JSON body, and answers the data', async () => {
    const result = await create().request({
      resource: 'posts',
      type: RequestTypes.CREATE,
      method: HTTP.Methods.POST,
      payload: { data: { title: 'a' } },
      query: { locale: 'vi' },
    });

    expect(result.data).toEqual({ ok: true });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].method).toBe('POST');
    expect(recorded[0].pathname).toBe('/posts');
    expect(recorded[0].query).toEqual({ locale: 'vi' });
    expect(recorded[0].body).toEqual({ title: 'a' });
  });

  test('paths default to the resource, and an explicit list is used as it is', async () => {
    const provider = create();

    await provider.request({
      resource: 'posts',
      type: RequestTypes.GET_ONE,
      method: HTTP.Methods.GET,
      paths: ['posts', '7'],
    });
    await provider.request({
      resource: 'posts',
      type: RequestTypes.GET_MANY,
      method: HTTP.Methods.GET,
    });

    expect(
      recorded.map((r) => {
        return r.pathname;
      }),
    ).toEqual(['/posts/7', '/posts']);
  });

  test('sends the tracing headers, and the list extras in x-request-extra', async () => {
    await create().request({
      resource: 'posts',
      type: RequestTypes.GET_LIST,
      method: HTTP.Methods.GET,
      extra: { facets: ['status'] } as never,
    });

    expect(recorded[0].headers.get('x-request-channel')).toBe('100_WEB');
    expect(recorded[0].headers.get('x-request-id')).toContain('ardor-admin-test');
    expect(recorded[0].headers.has('x-request-extra')).toBe(true);
  });

  test('a header the caller names wins over the computed one', async () => {
    await create().request({
      resource: 'posts',
      type: RequestTypes.SEND,
      method: HTTP.Methods.GET,
      headers: { 'x-request-channel': 'custom', 'x-tenant': 't1' },
    });

    expect(recorded[0].headers.get('x-request-channel')).toBe('custom');
    expect(recorded[0].headers.get('x-tenant')).toBe('t1');
  });
});

describe('send with a schema', () => {
  const send = (schema: IResponseSchema<string>) => {
    return create().send({ resource: 'posts', params: { method: HTTP.Methods.POST }, schema });
  };

  test('answers the value the schema returns', async () => {
    const result = await send({
      parse: (data) => {
        expect(data).toEqual({ ok: true });

        return 'checked';
      },
    });

    expect(result.data).toBe('checked');
  });

  test('is checked through the send react-admin holds too', async () => {
    const provider = create().value(new Container());
    const result = await provider.send({
      resource: 'posts',
      params: { method: HTTP.Methods.POST },
      schema: {
        parse: () => {
          return 'checked';
        },
      },
    });

    expect(result.data).toBe('checked');
  });

  test('rejects with a FetchSchemaError when the schema refuses', async () => {
    const error = await RejectionUtility.rejectionOf({
      task: send({
        parse: () => {
          throw getError({ message: 'refused' });
        },
      }),
    });

    expect(FetchSchemaError.is(error)).toBe(true);
  });
});

describe('requestList', () => {
  test('is a GET with the filter in the query, and no meta without extras', async () => {
    const result = await create().requestList({
      resource: 'posts',
      type: RequestTypes.GET_LIST,
      queryKey: { tenant: 't1' },
      filter: { where: { status: 'open' }, limit: 5 },
    });

    expect(recorded[0].method).toBe('GET');
    expect(recorded[0].query.tenant).toBe('t1');
    expect(JSON.parse(recorded[0].query.filter)).toEqual({ where: { status: 'open' }, limit: 5 });
    expect(result.data).toEqual([{ id: 1 }]);
    expect('meta' in result).toBe(false);
  });

  test('hands the extras a route answered to react-admin as meta.extra', async () => {
    const result = await create().requestList({
      resource: 'posts',
      type: RequestTypes.GET_LIST,
      queryKey: {},
      filter: { where: {} },
      extra: { facets: ['status'] } as never,
    });

    expect((result as { meta?: unknown }).meta).toEqual({ extra: { facets: { open: 3 } } });
  });

  test('getListHelper is gone: the hook is requestList', () => {
    expect('getListHelper' in create()).toBe(false);
    expect(typeof create().requestList).toBe('function');
  });
});

describe('CountRestDataProvider.requestList', () => {
  test('reads the total from /count, which gets no list extras and its own tracing id', async () => {
    const provider = new CountRestDataProvider({ url: baseURL, noAuth: { regex: /./ } }, info);

    const result = await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 5 },
        sort: { field: 'id', order: 'ASC' },
        filter: { status: 'open' },
        meta: { extra: { facets: ['status'] } },
      } as never,
    });

    expect(result.total).toBe(7);
    expect(result.meta).toEqual({ extra: { facets: { open: 3 } } });

    const list = recorded.find((r) => {
      return r.pathname === '/posts';
    });
    const count = recorded.find((r) => {
      return r.pathname === '/posts/count';
    });
    expect(list?.headers.has('x-request-extra')).toBe(true);
    expect(count?.headers.has('x-request-extra')).toBe(false);
    expect(JSON.parse(count?.query.where ?? 'null')).toEqual({ status: 'open' });
    expect(count?.headers.get('x-request-id')).not.toBe(list?.headers.get('x-request-id'));
  });
});

describe('a failed request', () => {
  const fail = (resource: string) => {
    return RejectionUtility.rejectionOf({
      task: create().request({ resource, type: RequestTypes.SEND, method: HTTP.Methods.GET }),
    });
  };

  test('a 5xx rejects with the generic message key, the rest kept and the error as cause', async () => {
    const error = await fail('broken');

    if (!ApplicationError.isApplicationError(error)) {
      throw getError({ message: 'not an ApplicationError' });
    }

    expect(error.message).toBe('ra.notification.http_error');
    expect(error.statusCode).toBe(500);
    expect(error.normalized.code).toBe('app.failed');
    expect(error.normalized.args).toEqual({ name: 'x' });
    expect(error.extra?.requestId).toBe('req-1');
    expect(error.cause instanceof Error ? error.cause.message : undefined).toBe('The server text');
  });

  test('a react-admin method rejects the same way', async () => {
    const error = await RejectionUtility.rejectionOf({
      task: create().value(new Container()).getOne('broken', { id: 1 }),
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ message: 'ra.notification.http_error', statusCode: 500 });
  });

  test('a 4xx keeps the server text and has no new cause', async () => {
    const error = await fail('invalid');

    expect(error).toMatchObject({ message: 'The server text', statusCode: 422 });
    expect(error instanceof Error ? error.cause : null).toBeUndefined();
  });
});
