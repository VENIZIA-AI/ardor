import { HTTP } from '@venizia/ignis-helpers/common';
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { Container } from '@venizia/ignis-inversion';
import {
  RequestBodyTypes,
  RequestChannel,
  RequestCountData,
  RequestTypes,
  type IApplicationInfo,
  type IRestDataProviderOptions,
  type ISendParams,
} from '@venizia/ardor-kernel';
import { HttpDataSource, HttpExtraRequest, HttpRepository } from '@venizia/ardor-kernel/repository';
import {
  CoreBindings,
  DefaultAuthService,
  DefaultNetworkRequestService,
  LocalStorageKeys,
} from '@venizia/ardor-kernel';
import { DefaultRestDataProvider } from '#src/data/rest.provider';
import type { IRestRequestOptions } from '#src/common/index';
import { RejectionUtility } from '@venizia/dev-configs/testing';

interface IRecordedRequest {
  method: string;
  pathname: string;
  query: Record<string, string>;
  headers: Headers;
  body: unknown;
}

const isRecord = (opts: { value: unknown }): opts is { value: Record<string, unknown> } => {
  const { value } = opts;

  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const parseFilterQuery = (opts: { raw?: string }): Record<string, unknown> => {
  const { raw } = opts;

  if (!raw) {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    const check = { value: parsed };

    if (isRecord(check)) {
      return check.value;
    }
  } catch (err) {
    console.error(err);
  }

  return {};
};

const createProvider = (opts: { baseURL: string }): DefaultRestDataProvider => {
  const { baseURL } = opts;
  const restDataProviderOptions: IRestDataProviderOptions = {
    url: baseURL,
    noAuth: { regex: /./ },
  };
  const applicationInfo: IApplicationInfo = {
    name: 'ardor-admin-test',
    version: '1.0.0',
    description: 'ARDOR test application',
  };

  return new DefaultRestDataProvider(restDataProviderOptions, applicationInfo);
};

let server: ReturnType<typeof Bun.serve>;
let baseURL = '';
const recordedRequests: IRecordedRequest[] = [];

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const url = new URL(req.url);
      let body: unknown = undefined;
      const contentType = req.headers.get('content-type') ?? '';

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        if (contentType.includes('application/json')) {
          try {
            const text = await req.text();

            body = text.length > 0 ? JSON.parse(text) : undefined;
          } catch (err) {
            console.error(err);
          }
        } else if (
          contentType.includes('multipart/form-data') ||
          contentType.includes('application/x-www-form-urlencoded')
        ) {
          try {
            const formData = await req.formData();
            const entries: Record<string, unknown> = {};
            formData.forEach((value, key) => {
              entries[key] = value;
            });
            body = entries;
          } catch (err) {
            console.error(err);
          }
        } else {
          try {
            const text = await req.text();

            body = text.length > 0 ? text : undefined;
          } catch (err) {
            console.error(err);
          }
        }
      }

      recordedRequests.push({
        method: req.method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body,
      });

      const segments = url.pathname.split('/').filter((segment) => {
        return segment.length > 0;
      });
      const isCollectionGet = req.method === 'GET' && segments.length === 1;

      // A bulk write on the collection answers the rows it touched, as an IGNIS bulk route does with
      // `x-request-count: 0`. One row, whatever was asked, so a result built from the requested ids
      // rather than the reported rows is caught.
      const isCollectionWrite =
        (req.method === 'PATCH' || req.method === 'DELETE') && segments.length === 1;

      if (isCollectionWrite) {
        return new Response(JSON.stringify([{ id: 1, status: 'archived' }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      // A route with list extras answers them beside the rows, marked by `x-response-extra`.
      if (isCollectionGet && req.headers.has('x-request-extra')) {
        return new Response(
          JSON.stringify({ data: [{ id: 1 }], extra: { facets: { status: { open: 3 } } } }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'content-range': 'items 0-0/42',
              'x-response-extra': 'facets',
            },
          },
        );
      }

      if (isCollectionGet && url.pathname === '/unranged') {
        return Response.json([{ id: 1 }, { id: 2 }]);
      }

      if (isCollectionGet) {
        return new Response(JSON.stringify([{ id: 1 }]), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'content-range': 'items 0-0/42',
          },
        });
      }

      return new Response(JSON.stringify({ id: 1 }), {
        status: 200,
        headers: {
          'content-type': 'application/json',
        },
      });
    },
  });
  baseURL = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.stop(true);
});

afterEach(() => {
  recordedRequests.length = 0;
});

describe('getList behavior', () => {
  test('sends filter.limit and filter.skip, and no filter.offset, based on pagination', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 2, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {},
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.pathname).toBe('/posts');

    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['limit']).toBe(10);
    expect(filter['skip']).toBe(10);
    expect(filter['offset']).toBeUndefined();
  });

  test('sends filter.order as array based on sort params', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'name', order: 'DESC' },
        filter: {},
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['order']).toEqual(['name DESC']);
  });

  test('forwards an extra param whose value is falsy but meant', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {},
        // Not pagination, sort, filter or meta - so these land in `rest` and are forwarded.
        archived: false,
        revision: 0,
        note: '',
        omitted: undefined,
      } as never,
    });

    expect(recordedRequests.length).toBe(1);
    const filter = parseFilterQuery({ raw: recordedRequests[0].query['filter'] });

    // A falsy value is a value: dropping it sends a different query than the caller wrote.
    expect(filter['where']).toEqual({ archived: false, revision: 0, note: '' });
  });

  test('wraps filter without where into where and lifts include and fields to filter root', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {
          title: 'ARDOR Architecture',
          status: 'published',
          include: ['author', 'tags'],
          fields: ['id', 'title'],
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['where']).toEqual({
      title: 'ARDOR Architecture',
      status: 'published',
    });
    expect(filter['include']).toEqual(['author', 'tags']);
    expect(filter['fields']).toEqual(['id', 'title']);
  });

  test('omits limit, skip, and offset when noLimit is true', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {
          noLimit: true,
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['limit']).toBeUndefined();
    expect(filter['skip']).toBeUndefined();
    expect(filter['offset']).toBeUndefined();
    expect(filter['noLimit']).toBeUndefined();
  });

  test('promotes filter.params and meta keys to top-level query parameters', async () => {
    const provider = createProvider({ baseURL });
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {
          title: 'IGNIS Inversion',
          params: { tenantKey: 'tenant-primary' },
        },
        meta: {
          viewMode: 'detailed',
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.query['tenantKey']).toBe('tenant-primary');
    expect(req.query['viewMode']).toBe('detailed');

    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['params']).toBeUndefined();
    expect(filter['tenantKey']).toBeUndefined();
    expect(filter['viewMode']).toBeUndefined();
  });

  test('resolves the number of rows as the total when the response has no content-range', async () => {
    const provider = createProvider({ baseURL });
    const result = await provider.getList({
      resource: 'unranged',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {},
      },
    });

    expect(result.total).toBe(2);
  });

  test('resolves total count parsed from content-range response header', async () => {
    const provider = createProvider({ baseURL });
    const result = await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 10 },
        sort: { field: 'id', order: 'ASC' },
        filter: {},
      },
    });

    expect(result.total).toBe(42);
    expect(result.data).toEqual([{ id: 1 }]);
  });
});

describe('the record id in the path', () => {
  const ids = ['a/b', 'a?b=c', 'a#b', 'a b', 'a%2Fb', '...', 'a..b'];

  test.each(ids)('getOne, update and delete send the id %p as one path segment', async (id) => {
    const provider = createProvider({ baseURL });
    const segment = encodeURIComponent(id);

    await provider.getOne({ resource: 'posts', params: { id } });
    await provider.update({
      resource: 'posts',
      params: { id, data: { title: 'x' }, previousData: {} },
    });
    await provider.delete({ resource: 'posts', params: { id } });

    expect(
      recordedRequests.map((request) => {
        return request.method;
      }),
    ).toEqual(['GET', 'PATCH', 'DELETE']);

    for (const request of recordedRequests) {
      expect(request.pathname).toBe(`/posts/${segment}`);
      expect(
        Object.keys(request.query).filter((key) => {
          return key !== 'filter';
        }),
      ).toEqual([]);
    }
  });

  test.each(['.', '..'])('the id %p is refused before any request', async (id) => {
    const provider = createProvider({ baseURL });

    const outcomes = await Promise.allSettled([
      provider.getOne({ resource: 'posts', params: { id } }),
      provider.delete({ resource: 'posts', params: { id } }),
    ]);

    expect(
      outcomes.map((outcome) => {
        return outcome.status;
      }),
    ).toEqual(['rejected', 'rejected']);
    expect(
      outcomes.map((outcome) => {
        return outcome.status === 'rejected' ? String(outcome.reason) : '';
      }),
    ).toEqual([
      expect.stringContaining('not a valid path segment'),
      expect.stringContaining('not a valid path segment'),
    ]);
    expect(recordedRequests).toEqual([]);
  });

  test('an empty id, a lone surrogate id and a resource with a line break are refused before any request', async () => {
    const provider = createProvider({ baseURL });

    const outcomes = await Promise.allSettled([
      provider.getOne({ resource: 'posts', params: { id: '' } }),
      provider.delete({ resource: 'posts', params: { id: '' } }),
      provider.getOne({ resource: 'posts', params: { id: '\uD800' } }),
      provider.getOne({ resource: '.\t.', params: { id: '1' } }),
    ]);

    expect(
      outcomes.map((outcome) => {
        return outcome.status;
      }),
    ).toEqual(Array(4).fill('rejected'));
    expect(recordedRequests).toEqual([]);
  });

  test('a numeric id is sent as it is', async () => {
    const provider = createProvider({ baseURL });

    await provider.getOne({ resource: 'posts', params: { id: 77 } });

    expect(recordedRequests[0]?.pathname).toBe('/posts/77');
  });
});

describe('getOne behavior', () => {
  test('requests resource by id and forwards meta.filter without params as query', async () => {
    const provider = createProvider({ baseURL });
    await provider.getOne({
      resource: 'posts',
      params: {
        id: 77,
        meta: {
          filter: {
            include: ['comments'],
            params: { locale: 'en-US' },
          },
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('GET');
    expect(req.pathname).toBe('/posts/77');
    expect(req.query['locale']).toBe('en-US');

    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['include']).toEqual(['comments']);
    expect(filter['params']).toBeUndefined();
  });
});

describe('getMany behavior', () => {
  test('sends where.id with inq merged over meta.filter.where', async () => {
    const provider = createProvider({ baseURL });
    await provider.getMany({
      resource: 'posts',
      params: {
        ids: [101, 102, 103],
        meta: {
          filter: {
            where: { isPublished: true },
            params: { scope: 'workspace' },
          },
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('GET');
    expect(req.pathname).toBe('/posts');
    expect(req.query['scope']).toBe('workspace');

    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['where']).toEqual({
      isPublished: true,
      id: { inq: [101, 102, 103] },
    });
    expect(filter['params']).toBeUndefined();
  });

  // A body-filter POST /<resource>/find reached the kernel's shared read and skipped a controller's
  // overridden find(), so a tenant-scoped app read every tenant's rows (IGNIS #92). However long the
  // id list, getMany stays on the collection GET, the route the controller scopes.
  // The stub server refuses a request line this long (the 431 a real server answers), so the test
  // reads what getMany hands the transport.
  test('keeps a long id list on the collection GET, never a POST read route', async () => {
    const provider = createProvider({ baseURL });
    const doRequest = spyOn(provider.getNetworkService(), 'doRequest').mockResolvedValue({
      data: [],
    });
    const ids = Array.from({ length: 400 }, (_, index) => {
      return `0190a1b2-c3d4-7e5f-8a9b-${String(index).padStart(12, '0')}`;
    });

    await provider.getMany({ resource: 'posts', params: { ids } });

    expect(doRequest).toHaveBeenCalledTimes(1);
    const sent = doRequest.mock.calls[0][0];
    expect(sent.method).toBe('GET');
    expect(sent.paths).toEqual(['posts']);
    expect(sent.body).toBeUndefined();
    expect(sent.query).toMatchObject({ filter: { where: { id: { inq: ids } } } });
  });
});

describe('getManyReference behavior', () => {
  test('sets target reference id in where clause and applies pagination', async () => {
    const provider = createProvider({ baseURL });
    await provider.getManyReference({
      resource: 'comments',
      params: {
        target: 'postId',
        id: 999,
        pagination: { page: 3, perPage: 5 },
        sort: { field: 'createdAt', order: 'DESC' },
        filter: {
          isApproved: true,
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('GET');
    expect(req.pathname).toBe('/comments');

    const filter = parseFilterQuery({ raw: req.query['filter'] });
    expect(filter['where']).toEqual({
      isApproved: true,
      postId: 999,
    });
    expect(filter['limit']).toBe(5);
    expect(filter['skip']).toBe(10);
    expect(filter['offset']).toBeUndefined();
    expect(filter['order']).toEqual(['createdAt DESC']);
  });

  test('sends the reference filter without pagination instead of throwing, like getList', async () => {
    const provider = createProvider({ baseURL });
    const params: Parameters<typeof provider.getManyReference>[0]['params'] = {
      target: 'postId',
      id: 7,
      pagination: { page: 1, perPage: 10 },
      sort: { field: 'id', order: 'ASC' },
      filter: {},
    };
    // ra-core types pagination as required, but a JavaScript caller or a hand-built query omits it.
    Reflect.deleteProperty(params, 'pagination');

    await provider.getManyReference({ resource: 'comments', params });

    expect(recordedRequests.length).toBe(1);
    const filter = parseFilterQuery({ raw: recordedRequests[0].query['filter'] });
    expect(filter['where']).toEqual({ postId: 7 });
  });
});

describe('mutation operations behavior', () => {
  test('create posts record body to resource path', async () => {
    const provider = createProvider({ baseURL });
    await provider.create({
      resource: 'posts',
      params: {
        data: { title: 'New Article', content: 'ARDOR content' },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('POST');
    expect(req.pathname).toBe('/posts');
    expect(req.body).toEqual({ title: 'New Article', content: 'ARDOR content' });
  });

  test('update patches resource by id with record body', async () => {
    const provider = createProvider({ baseURL });
    await provider.update({
      resource: 'posts',
      params: {
        id: 456,
        data: { title: 'Patched Title' },
        previousData: { id: 456, title: 'Original' },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('PATCH');
    expect(req.pathname).toBe('/posts/456');
    expect(req.body).toEqual({ title: 'Patched Title' });
  });

  test('updateMany sends one bulk patch with the id selector in the body', async () => {
    const provider = createProvider({ baseURL });
    await provider.updateMany({
      resource: 'posts',
      params: {
        ids: [11, 22, 33],
        data: { status: 'archived' },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('PATCH');
    expect(req.pathname).toBe('/posts');
    expect(req.body).toEqual({ status: 'archived', where: { id: { inq: [11, 22, 33] } } });
    // Never both: the route answers 400 when `where` arrives in the query AND the body.
    expect(req.query).toEqual({});
  });

  /**
   * The reason the selector moved. In the query, 400 UUIDs drew a 431 from an IGNIS server and a
   * proxy with 8k buffers refuses near 170; in the body the request line stays the resource path.
   */
  test('updateMany keeps a 2000-id selector off the request line', async () => {
    const provider = createProvider({ baseURL });
    // UUID-shaped and deterministic: the length is what loads the request line.
    const ids = Array.from({ length: 2000 }, (_, index) => {
      return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    });

    await provider.updateMany({ resource: 'posts', params: { ids, data: { status: 'archived' } } });

    expect(recordedRequests.length).toBe(1);
    expect(recordedRequests[0].query).toEqual({});
    expect(recordedRequests[0].body).toMatchObject({ where: { id: { inq: ids } } });
  });

  /**
   * react-admin's bulk results carry ids, and `data` may be absent. A body that is not a row array -
   * a hand-written route answering `{ count }` - gives no ids to report, so none are claimed.
   */
  test('updateMany and deleteMany leave data out when the body is not a row array', async () => {
    const counting = Bun.serve({
      port: 0,
      fetch: () => {
        return Response.json({ count: 2 });
      },
    });

    try {
      const provider = createProvider({ baseURL: `http://127.0.0.1:${counting.port}` });

      const updated = await provider.updateMany({
        resource: 'posts',
        params: { ids: [1, 2], data: { status: 'archived' } },
      });
      const deleted = await provider.deleteMany({ resource: 'posts', params: { ids: [1, 2] } });

      expect(updated).toEqual({ data: undefined });
      expect(deleted).toEqual({ data: undefined });
    } finally {
      await counting.stop(true);
    }
  });

  test('updateMany refuses data that carries its own where field', () => {
    const provider = createProvider({ baseURL });

    expect(() => {
      return provider.updateMany({
        resource: 'posts',
        params: { ids: [1], data: { where: 'north gate' } },
      });
    }).toThrow(/"where" field.*row selector/);
    expect(recordedRequests.length).toBe(0);
  });

  test('updateMany throws error when ids array is empty', async () => {
    const provider = createProvider({ baseURL });
    expect(() => {
      return provider.updateMany({
        resource: 'posts',
        params: {
          ids: [],
          data: { status: 'archived' },
        },
      });
    }).toThrow('[updateMany] No IDs to execute update!');
  });

  test('delete sends delete request to resource by id', async () => {
    const provider = createProvider({ baseURL });
    await provider.delete({
      resource: 'posts',
      params: {
        id: 555,
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('DELETE');
    expect(req.pathname).toBe('/posts/555');
  });

  // One request, not one per id: the fan-out was not atomic, and a failure part-way reported one
  // error after the other deletes had already landed.
  test('deleteMany sends one bulk delete with the id selector in the body', async () => {
    const provider = createProvider({ baseURL });
    await provider.deleteMany({
      resource: 'posts',
      params: {
        ids: [201, 202, 203],
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('DELETE');
    expect(req.pathname).toBe('/posts');
    expect(req.body).toEqual({ where: { id: { inq: [201, 202, 203] } } });
    expect(req.query).toEqual({});
  });

  test('deleteMany throws error when ids array is empty', async () => {
    const provider = createProvider({ baseURL });
    expect(() => {
      return provider.deleteMany({
        resource: 'posts',
        params: {
          ids: [],
        },
      });
    }).toThrow('[deleteMany] No IDs to execute delete!');
  });
});

describe('send behavior', () => {
  test('forwards method, body, query, headers, and requestCountData with default requestType', async () => {
    const provider = createProvider({ baseURL });
    const networkService = provider.getNetworkService();
    const doRequestSpy = spyOn(networkService, 'doRequest');

    await provider.send({
      resource: 'analytics',
      params: {
        method: HTTP.Methods.POST,
        query: { timeframe: 'monthly' },
        headers: { 'x-client-platform': 'ardor-web' },
        requestCountData: RequestCountData.DATA_ONLY,
        payload: { data: { metrics: ['views', 'clicks'] } },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.method).toBe('POST');
    expect(req.pathname).toBe('/analytics');
    expect(req.query['timeframe']).toBe('monthly');
    expect(req.headers.get('x-client-platform')).toBe('ardor-web');
    expect(req.headers.get('x-request-count')).toBe(RequestCountData.DATA_ONLY);
    expect(req.body).toEqual({ metrics: ['views', 'clicks'] });

    expect(doRequestSpy).toHaveBeenCalled();
    const firstCallArgs = doRequestSpy.mock.calls[0][0];
    expect(firstCallArgs.type).toBe(RequestTypes.SEND);
  });

  test('a number header is sent as its text, and a null one removes the header of that name', async () => {
    const provider = createProvider({ baseURL });
    const headers: Record<string, string | number> = { 'x-count': 5, 'x-request-count': 0 };
    // What an untyped caller can pass: the type allows no null.
    Reflect.set(headers, 'x-request-count', null);

    await provider.send({
      resource: 'analytics',
      params: { method: HTTP.Methods.GET, headers },
    });

    expect(recordedRequests[0].headers.get('x-count')).toBe('5');
    expect(recordedRequests[0].headers.has('x-request-count')).toBe(false);
  });

  test('forwards form-url-encoded bodyType correctly', async () => {
    const provider = createProvider({ baseURL });
    await provider.send({
      resource: 'oauth/token',
      params: {
        method: HTTP.Methods.POST,
        payload: {
          data: { ['grant_type']: 'password', username: 'ardor-admin' },
          type: RequestBodyTypes.FORM_URL_ENCODED,
        },
      },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(req.body).toEqual({ ['grant_type']: 'password', username: 'ardor-admin' });
  });

  test('throws error when method is missing', async () => {
    const provider = createProvider({ baseURL });
    expect(() => {
      return provider.send({
        resource: 'invalid',
        params: {},
      });
    }).toThrow('[send] Invalid http method to send request!');
  });
});

describe('list extras', () => {
  const listParams = (meta?: Record<string, unknown>) => {
    return {
      pagination: { page: 1, perPage: 10 },
      sort: { field: 'id', order: 'ASC' as const },
      filter: {},
      ...(meta ? { meta } : {}),
    };
  };

  test('asks for meta.extra in x-request-extra and answers it in meta.extra', async () => {
    const provider = createProvider({ baseURL });

    const result = await provider.getList({
      resource: 'posts',
      params: listParams({ extra: { facets: ['status'] }, tenant: 't-1' }),
    });

    const req = recordedRequests[0];
    expect(req.headers.get('x-request-extra')).toBe(
      HttpExtraRequest.toHeader({ extra: { facets: ['status'] } }) ?? null,
    );
    expect(req.query['extra']).toBeUndefined();
    expect(req.query['tenant']).toBe('t-1');
    expect(result.data).toEqual([{ id: 1 }]);
    expect(result.total).toBe(42);
    expect(result.meta).toEqual({ extra: { facets: { status: { open: 3 } } } });
  });

  test('asks for nothing and answers no meta without meta.extra', async () => {
    const provider = createProvider({ baseURL });

    const result = await provider.getList({ resource: 'posts', params: listParams() });

    expect(recordedRequests[0].headers.has('x-request-extra')).toBe(false);
    expect(result.meta).toBeUndefined();
  });

  test('getManyReference asks and answers the same way', async () => {
    const provider = createProvider({ baseURL });

    const result = await provider.getManyReference({
      resource: 'posts',
      params: { ...listParams({ extra: { facets: ['status'] } }), target: 'authorId', id: 7 },
    });

    expect(recordedRequests[0].headers.has('x-request-extra')).toBe(true);
    expect(result.meta).toEqual({ extra: { facets: { status: { open: 3 } } } });
  });
});

describe('getDataSourceAuth', () => {
  // A repository built on it sends the provider's channel and a tracing id named after the app.
  test('hands an HttpDataSource the request channel and tracing id of this provider', async () => {
    const dataProvider = createProvider({ baseURL }).value(new Container());

    const posts = new HttpRepository<{ id: number }>({
      dataSource: new HttpDataSource({ baseUrl: baseURL, ...dataProvider.getDataSourceAuth() }),
      resource: 'posts',
    });
    await posts.find({ filter: {} });

    expect(recordedRequests.length).toBe(1);
    expect(recordedRequests[0].headers.get('x-request-channel')).toBe(RequestChannel.WEB);
    expect(recordedRequests[0].headers.get('x-request-id')).toStartWith('ardor-admin-test_');
  });
});

describe('react-admin provider adapter behavior', () => {
  test('returns adapter with positional react-admin signatures and matching network service', async () => {
    const provider = createProvider({ baseURL });
    const container = new Container();
    const dataProvider = provider.value(container);

    expect(dataProvider.getNetworkService()).toBe(provider.getNetworkService());

    const listResult = await dataProvider.getList('posts', {
      pagination: { page: 1, perPage: 10 },
      sort: { field: 'id', order: 'ASC' },
      filter: {},
    });
    expect(listResult.data).toEqual([{ id: 1 }]);
    expect(listResult.total).toBe(42);

    const oneResult = await dataProvider.getOne('posts', { id: 300 });
    expect(oneResult.data).toEqual({ id: 1 });

    const createResult = await dataProvider.create('posts', {
      data: { title: 'Created via adapter' },
    });
    expect(createResult.data).toEqual({ id: 1 });

    const updateResult = await dataProvider.update('posts', {
      id: 300,
      data: { title: 'Patched via adapter' },
      previousData: { id: 300 },
    });
    expect(updateResult.data).toEqual({ id: 1 });

    const updateManyResult = await dataProvider.updateMany('posts', {
      ids: [1, 2],
      data: { status: 'adapter-active' },
    });
    // Asked for 1 and 2; the server reports touching 1. The result is what was written.
    expect(updateManyResult.data).toEqual([1]);

    const deleteResult = await dataProvider.delete('posts', { id: 300 });
    expect(deleteResult.data).toEqual({ id: 1 });

    const deleteManyResult = await dataProvider.deleteMany('posts', { ids: [1, 2] });
    expect(deleteManyResult.data).toEqual([1]);
  });

  test('forwards send options object through provider adapter', async () => {
    const provider = createProvider({ baseURL });
    const container = new Container();
    const dataProvider = provider.value(container);

    const sendResult = await dataProvider.send({
      resource: 'health-check',
      params: { method: HTTP.Methods.GET },
    });

    expect(sendResult.data).toEqual([{ id: 1 }]);
    expect(recordedRequests.length).toBe(1);
    expect(recordedRequests[0].pathname).toBe('/health-check');
  });
});

describe('network service header configuration behavior', () => {
  test('includes newly set headers on subsequent requests', async () => {
    const provider = createProvider({ baseURL });
    provider.getNetworkService().setHeaders({
      headers: { 'x-tenant-id': 'tenant-ignis-001' },
    });

    await provider.getOne({
      resource: 'posts',
      params: { id: 888 },
    });

    expect(recordedRequests.length).toBe(1);
    const req = recordedRequests[0];
    expect(req.headers.get('x-tenant-id')).toBe('tenant-ignis-001');
  });
});

describe('network service creation', () => {
  const applicationInfo: IApplicationInfo = {
    name: 'ardor-admin-test',
    version: '1.0.0',
    description: 'x',
  };

  test('value() hands the network service the auth service of the container, so a refresh path refreshes', async () => {
    localStorage.clear();
    const authService = new DefaultAuthService();
    authService.saveAuth({ userId: 7, token: { value: 'stale', type: 'Bearer' } });
    const container = new Container();
    container.bind({ key: CoreBindings.DEFAULT_AUTH_SERVICE }).toValue(authService);
    const provider = new DefaultRestDataProvider(
      { url: baseURL, authRecovery: { refreshTokenPath: '/auth/refresh' } },
      applicationInfo,
    );
    provider.value(container);
    const service = provider.getNetworkService();
    spyOn(service, 'doRequest').mockResolvedValue({ data: { token: 'fresh' } });

    const isRefreshed = await service.refresh();

    expect(isRefreshed).toBe(true);
    expect(authService.getAuth()?.value).toBe('fresh');
  });

  test('without an auth service in the container a refresh path refreshes nothing', async () => {
    const provider = new DefaultRestDataProvider(
      { url: baseURL, authRecovery: { refreshTokenPath: '/auth/refresh' } },
      applicationInfo,
    );
    provider.value(new Container());

    const isRefreshed = await provider.getNetworkService().refresh();

    expect(isRefreshed).toBe(false);
  });

  test('createNetworkService is the one place the service is built, once, on first use', () => {
    let built = 0;

    class CountingProvider extends DefaultRestDataProvider {
      protected override createNetworkService() {
        built += 1;

        return super.createNetworkService();
      }
    }

    const provider = new CountingProvider({ url: baseURL }, applicationInfo);
    expect(built).toBe(0);

    const service = provider.getNetworkService();
    expect(provider.getNetworkService()).toBe(service);
    expect(built).toBe(1);
  });

  test('a subclass can return a network service that overrides its hooks', async () => {
    class TokenService extends DefaultNetworkRequestService {
      protected override resolveAuthToken() {
        return { value: 'from-the-override', type: 'Bearer' };
      }
    }

    class TokenProvider extends DefaultRestDataProvider {
      protected override createNetworkService() {
        return new TokenService({
          name: 'token-service',
          baseURL: this.restDataProviderOptions.url,
        });
      }
    }

    recordedRequests.length = 0;
    const tokenProvider = new TokenProvider({ url: baseURL }, applicationInfo);
    await tokenProvider.getOne({
      resource: 'posts',
      params: { id: 1 },
    });

    expect(recordedRequests[0].headers.get('authorization')).toBe('Bearer from-the-override');
  });
});

describe('buildListFilter', () => {
  // The cases of the filter itself are in list-filter.test.ts: buildListFilter is a one-line delegate of
  // ListFilterBuilder.build. What stays here is what the delegate means for a subclass.
  test('stays a protected hook: an override is what getList sends', async () => {
    class OneRowProvider extends DefaultRestDataProvider {
      protected override buildListFilter(
        opts: Parameters<DefaultRestDataProvider['buildListFilter']>[0],
      ) {
        const built = super.buildListFilter(opts);

        return { ...built, filter: { ...built.filter, limit: 1 } };
      }
    }

    const provider = new OneRowProvider(
      { url: baseURL, noAuth: { regex: /./ } },
      { name: 'ardor-admin-test', version: '1.0.0', description: 'x' },
    );

    recordedRequests.length = 0;
    await provider.getList({
      resource: 'posts',
      params: {
        pagination: { page: 1, perPage: 50 },
        sort: { field: 'id', order: 'ASC' },
        filter: {},
      },
    });

    expect(parseFilterQuery({ raw: recordedRequests[0].query.filter }).limit).toBe(1);
  });

  test('getList and getManyReference send the same filter apart from the reference key', async () => {
    const paging = {
      pagination: { page: 2, perPage: 7 },
      sort: { field: 'id', order: 'ASC' as const },
      filter: { status: 'open' },
    };
    const sent = createProvider({ baseURL });

    recordedRequests.length = 0;
    await sent.getList({ resource: 'posts', params: paging });
    await sent.getManyReference({
      resource: 'comments',
      params: { ...paging, target: 'postId', id: 9 },
    });

    const listFilter = parseFilterQuery({ raw: recordedRequests[0].query.filter });
    const referenceFilter = parseFilterQuery({ raw: recordedRequests[1].query.filter });

    expect(referenceFilter).toEqual({
      ...listFilter,
      where: { ...(listFilter.where as object), postId: 9 },
    });
  });
});

describe('per-call headers', () => {
  test('a header named in another case than the computed one replaces it', async () => {
    const provider = createProvider({ baseURL });
    recordedRequests.length = 0;

    await provider.send({
      resource: 'echo',
      params: {
        method: HTTP.Methods.POST,
        payload: { data: { a: 1 } },
        headers: { 'Content-Type': 'text/plain' },
      },
    });

    expect(recordedRequests[0].headers.get('content-type')).toBe('text/plain');
  });
});

describe('noAuth options', () => {
  const applicationInfo: IApplicationInfo = { name: 'app', version: '1.0.0', description: 'app' };

  test.each([{ noAuthPaths: ['/auth/sign-in'] }, { noAuthPathRegex: /./ }])(
    'the provider refuses the removed key of %p when it is built',
    (legacy) => {
      const options = { url: 'http://localhost', ...legacy };

      expect(() => {
        return new DefaultRestDataProvider(options, applicationInfo);
      }).toThrow(
        /\[DefaultRestDataProvider\] noAuthPath\w* was replaced by noAuth: \{ paths, regex \}/,
      );
    },
  );

  test('the message names the provider class that was built', () => {
    class ShopRestDataProvider extends DefaultRestDataProvider {}
    const options = { url: 'http://localhost', ...{ noAuthPaths: [] } };

    expect(() => {
      return new ShopRestDataProvider(options, applicationInfo);
    }).toThrow('[ShopRestDataProvider] noAuthPaths was replaced');
  });

  test('noAuth.paths and noAuth.regex reach the network service', async () => {
    const provider = new DefaultRestDataProvider(
      { url: baseURL, noAuth: { paths: ['open'], regex: '^public' } },
      applicationInfo,
    );
    const service = provider.getNetworkService();

    const props = (resource: string) => {
      return service.getRequestProps({
        resource,
        restDataProviderOptions: { url: baseURL },
        applicationInfo,
      });
    };

    localStorage.setItem(LocalStorageKeys.scoped({}).token, JSON.stringify({ value: 't' }));

    expect(new Headers(props('open').headers).has('authorization')).toBe(false);
    expect(new Headers(props('public-things').headers).has('authorization')).toBe(false);
    expect(new Headers(props('orders').headers).has('authorization')).toBe(true);
    localStorage.clear();
  });
});

describe('the removed body options', () => {
  test.each([{ body: { a: 1 } }, { bodyType: RequestBodyTypes.JSON }])(
    'send refuses %p before anything is sent',
    async (legacy) => {
      recordedRequests.length = 0;
      const params: ISendParams = { method: HTTP.Methods.POST };
      Object.assign(params, legacy);
      const error = await RejectionUtility.rejectionOf({
        task: createProvider({ baseURL }).value(new Container()).send({ resource: 'echo', params }),
      });

      expect(String(error)).toContain('was replaced by payload: { data, type }');
      expect(recordedRequests).toHaveLength(0);
    },
  );

  test('a subclass that calls request with the removed body is refused', async () => {
    class LegacyProvider extends DefaultRestDataProvider {
      legacy() {
        const options: IRestRequestOptions = {
          resource: 'echo',
          type: RequestTypes.SEND,
          method: HTTP.Methods.POST,
        };
        Object.assign(options, { body: { a: 1 } });

        return this.request(options);
      }
    }

    recordedRequests.length = 0;
    const provider = new LegacyProvider(
      { url: baseURL, noAuth: { regex: /./ } },
      {
        name: 'app',
        version: '1.0.0',
        description: 'app',
      },
    );
    const error = await RejectionUtility.rejectionOf({
      task: (async () => {
        return provider.legacy();
      })(),
    });

    expect(String(error)).toContain('[LegacyProvider] body was replaced');
    expect(recordedRequests).toHaveLength(0);
  });
});
