import { RequestCountData, RequestTypes } from '#src/common/index';
import { NetworkResponseReader } from '#src/network/response.reader';
import { HTTPResponseReader } from '@venizia/ignis-helpers/core';
import { ApplicationError } from '@venizia/ignis-inversion';
import { describe, expect, test } from 'bun:test';

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) => {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
};

describe('NetworkResponseReader.read', () => {
  test('a 204 is an empty object', async () => {
    const result = await NetworkResponseReader.read({
      response: new Response(null, { status: 204 }),
      type: RequestTypes.DELETE,
    });

    expect(result).toEqual({ data: {} });
  });

  test('a list body is rows, with the total of Content-Range', async () => {
    const result = await NetworkResponseReader.read({
      response: json([{ id: 1 }, { id: 2 }], { 'content-range': 'items 0-1/10' }),
      type: RequestTypes.GET_LIST,
    });

    expect(result).toEqual({ data: [{ id: 1 }, { id: 2 }], total: 10 });
  });

  test('a list body with the count in it keeps the count, and the extras beside it', async () => {
    const result = await NetworkResponseReader.read({
      response: json(
        { data: [{ id: 1 }], count: 4, extra: { facets: { open: 3 } } },
        { 'x-response-extra': 'facets' },
      ),
      type: RequestTypes.GET_LIST,
      requestCountData: RequestCountData.DATA_WITH_COUNT,
    });

    expect(result).toEqual({
      data: [{ id: 1 }],
      count: 4,
      total: 1,
      extra: { facets: { open: 3 } },
    });
  });

  test('an attachment is a Blob with its file name and Content-Disposition', async () => {
    const contentDisposition = "attachment; filename*=UTF-8''a%20b.txt";
    const result = await NetworkResponseReader.read({
      response: new Response('content', {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': contentDisposition,
        },
      }),
      type: RequestTypes.SEND,
    });

    expect(result.data).toBeInstanceOf(Blob);
    expect(result.filename).toBe('a b.txt');
    expect(result.contentDisposition).toBe(contentDisposition);
  });

  test('a quoted and a bare file name are read, and none is not an error', async () => {
    const read = (contentDisposition: string) => {
      return NetworkResponseReader.read({
        response: new Response('x', {
          headers: { 'content-type': 'text/plain', 'content-disposition': contentDisposition },
        }),
        type: RequestTypes.SEND,
      });
    };

    const result = await read('attachment; filename="q.csv"');
    expect(result.filename).toBe('q.csv');
    const result2 = await read('attachment; filename=bare.csv');
    expect(result2.filename).toBe('bare.csv');
    const result3 = await read('attachment');
    expect(result3.filename).toBeUndefined();
  });
});

describe('NetworkResponseReader.readFilename', () => {
  const read = (header?: string) => {
    const headers = new Headers(header === undefined ? {} : { 'content-disposition': header });

    return NetworkResponseReader.readFilename({ headers });
  };

  test('filename* is UTF-8 decoded and wins over filename', () => {
    expect(
      read('attachment; filename="fallback.txt"; filename*=UTF-8\'\'b%C3%A1o%20c%C3%A1o.pdf'),
    ).toBe('báo cáo.pdf');
    expect(read("attachment; filename*=UTF-8''a%20b.txt")).toBe('a b.txt');
  });

  test('a quoted or a bare filename is read', () => {
    expect(read('attachment; filename="q.csv"')).toBe('q.csv');
    expect(read('attachment; filename=bare.csv')).toBe('bare.csv');
  });

  test('no header, no name, or a bad escape gives undefined, never a throw', () => {
    expect(read()).toBeUndefined();
    expect(read('attachment')).toBeUndefined();
    // IGNIS drops a filename* it cannot decode: ARDOR used to answer the raw text ('100%.txt').
    expect(read("attachment; filename*=UTF-8''100%.txt")).toBeUndefined();
  });

  test('a bad escape in filename* falls back to the plain filename', () => {
    expect(read('attachment; filename="fallback.txt"; filename*=UTF-8\'\'100%.txt')).toBe(
      'fallback.txt',
    );
  });

  test('it names the same file as read does', async () => {
    const response = new Response('x', {
      headers: {
        'content-type': 'text/plain',
        'content-disposition': 'attachment; filename="q.csv"',
      },
    });
    const result = await NetworkResponseReader.read({ response, type: RequestTypes.SEND });

    expect(NetworkResponseReader.readFilename({ headers: response.headers })).toBe(result.filename);
  });
});

describe('the count of x-response-count', () => {
  // The header as a server or a proxy may write it; `Headers` trims the outer spaces.
  test.each<[string | undefined, number | undefined]>([
    ['0', 0],
    ['7', 7],
    ['007', 7],
    [' 12 ', 12],
    ['99999999999999999999', 1e20],
    ['12abc', undefined],
    ['12, 12', undefined],
    ['1.5', undefined],
    ['-1', undefined],
    ['+5', undefined],
    ['1e3', undefined],
    ['0x10', undefined],
    ['9'.repeat(400), undefined],
    ['', undefined],
    ['abc', undefined],
    ['Infinity', undefined],
    [undefined, undefined],
  ])('%p reads as %p', (header, count) => {
    const headers = new Headers(header === undefined ? {} : { 'x-response-count': header });
    const result = NetworkResponseReader.convert({
      response: { data: { id: 1 }, headers },
      type: RequestTypes.SEND,
    });

    expect(result.count).toBe(count);
  });
});

describe('NetworkResponseReader.convert', () => {
  const headers = new Headers();

  test('a row that is not a list becomes a list of one, with its own count as the total', () => {
    expect(
      NetworkResponseReader.convert({
        response: { data: { id: 1 }, headers },
        type: RequestTypes.GET_LIST,
      }),
    ).toEqual({ data: [{ id: 1 }], total: 1 });
  });

  test('a body that carries no count is refused when one is required', () => {
    for (const data of [null, 'text', [1]]) {
      expect(() => {
        return NetworkResponseReader.convert({
          response: { data, headers },
          type: RequestTypes.GET_LIST,
          requestCountData: RequestCountData.DATA_WITH_COUNT,
        });
      }).toThrow('Invalid response format');
    }
  });

  test('another request type reads the count header, and a missing or bad one is no count', () => {
    const read = (count?: string) => {
      return NetworkResponseReader.convert({
        response: {
          data: { ok: true },
          headers: new Headers(count ? { 'x-response-count': count } : {}),
        },
        type: RequestTypes.SEND,
      });
    };

    expect(read('7')).toEqual({ data: { ok: true }, count: 7 });
    expect(read()).toEqual({ data: { ok: true }, count: undefined });
    expect(read('abc')).toEqual({ data: { ok: true }, count: undefined });
  });
});

describe('the error of a failed response, read under the ERROR_ROOT_KEY', () => {
  test('is an ApplicationError with the status, the server text and the request id', async () => {
    const error = await HTTPResponseReader.toApplicationError({
      rootKey: NetworkResponseReader.ERROR_ROOT_KEY,
      response: json(
        {
          error: {
            statusCode: 409,
            message: 'Order already paid',
            requestId: 'req-1',
            extra: { transaction: 'tx-9' },
          },
        },
        {},
        409,
      ),
    });

    expect(ApplicationError.isApplicationError(error)).toBe(true);
    expect((error as { statusCode: number }).statusCode).toBe(409);
    expect(error.message).toBe('Order already paid');
    expect((error as { extra: unknown }).extra).toEqual({
      transaction: 'tx-9',
      requestId: 'req-1',
    });
  });

  test('a body that says nothing falls back to the HTTP status', async () => {
    const error = await HTTPResponseReader.toApplicationError({
      rootKey: NetworkResponseReader.ERROR_ROOT_KEY,
      response: new Response('', { status: 503 }),
    });

    expect(error.message).toBe('HTTP 503');
  });

  test('names the root key the data source auth shares', () => {
    expect(NetworkResponseReader.ERROR_ROOT_KEY).toBe('error');
  });
});
