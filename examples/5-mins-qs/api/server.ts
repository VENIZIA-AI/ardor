// A stand-in for the IGNIS API the quickstart talks to: one sign-in endpoint and one resource with
// the list contract ARDOR's data provider reads (JSON rows + `content-range: records a-b/total`).
import 'reflect-metadata';

import { Parser } from '@venizia/ignis-helpers/core';

const PRODUCTS = Array.from({ length: 27 }, (_, index) => {
  return {
    id: index + 1,
    name: `Product ${String(index + 1).padStart(2, '0')}`,
    price: 1000 + index * 250,
  };
});

const TOKEN = 'quickstart-token';

const json = (body: unknown, init: ResponseInit = {}) => {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
};

const numberAt = (opts: { source: unknown; path: string[] }): number | undefined => {
  const found = Parser.read({ value: opts.source, path: opts.path });

  return typeof found === 'number' ? found : undefined;
};

const server = Bun.serve({
  port: 3100,
  fetch: async (request) => {
    const url = new URL(request.url);

    // IGNIS's sign-in route and body: `{ identifier: { scheme, value }, credential: { scheme, value } }`.
    if (url.pathname === '/api/auth/sign-in' && request.method === 'POST') {
      const body: unknown = await request.json();
      const identifier = Parser.read({ value: body, path: ['identifier', 'value'] });
      const credential = Parser.read({ value: body, path: ['credential', 'value'] });

      if (identifier !== 'admin' || credential !== 'admin') {
        return json(
          { error: { message: 'Invalid credentials', statusCode: 401 } },
          { status: 401 },
        );
      }

      // IGNIS answers whatever the application's signIn returns; this is the recommended shape.
      return json({ userId: 1, roles: ['admin'], token: { value: TOKEN, type: 'Bearer' } });
    }

    if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
      return json({ error: { message: 'Unauthorized', statusCode: 401 } }, { status: 401 });
    }

    if (url.pathname === '/api/products' && request.method === 'GET') {
      const filter: unknown = JSON.parse(url.searchParams.get('filter') ?? '{}');
      const minimumPrice = numberAt({ source: filter, path: ['where', 'price', 'gte'] });
      const matching =
        minimumPrice === undefined
          ? PRODUCTS
          : PRODUCTS.filter((row) => {
              return row.price >= minimumPrice;
            });
      const skip = numberAt({ source: filter, path: ['skip'] }) ?? 0;
      const limit = numberAt({ source: filter, path: ['limit'] }) ?? matching.length;
      const rows = matching.slice(skip, skip + limit);
      // An empty page has a size but no range; IGNIS writes `records */N` for it.
      const range = rows.length
        ? `records ${skip}-${skip + rows.length - 1}/${matching.length}`
        : `records */${matching.length}`;

      return json(rows, { headers: { 'content-range': range } });
    }

    const single = url.pathname.match(/^\/api\/products\/(\d+)$/);

    if (single && request.method === 'GET') {
      const product = PRODUCTS.find((row) => {
        return row.id === Number(single[1]);
      });

      return product
        ? json(product)
        : json({ error: { message: 'Not found', statusCode: 404 } }, { status: 404 });
    }

    return json({ error: { message: 'Not found', statusCode: 404 } }, { status: 404 });
  },
});

console.log(`[api] listening on http://127.0.0.1:${server.port}/api - sign in with admin / admin`);
