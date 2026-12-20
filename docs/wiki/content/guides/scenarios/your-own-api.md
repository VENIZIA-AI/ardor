---
title: Point the admin at your own API
description: Use the admin with your backend, IGNIS or not.
---

# Point the admin at your own API

**Goal:** use the admin with your backend, IGNIS or not.

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a backend.

## Steps

### 1. Set the URL

The preset reads `VITE_API_URL`, which defaults to `/api`. In dev, `API_URL` in `.env` proxies `/api` to your backend. No code needed.

### 2. Check what the provider sends

The data provider speaks this contract. An IGNIS backend speaks it already, so nothing more to do. The full query and header rules are in [HTTP request and response mapping](../../references/data-provider#http-request-and-response-mapping).

| Action | Request |
|---|---|
| List | `GET /{resource}?filter=<JSON with where, order, limit, skip>` |
| List total | Read from the `Content-Range` header, such as `records 0-9/27` |
| Get one | `GET /{resource}/{id}` |
| Create | `POST /{resource}` |
| Update | `PATCH /{resource}/{id}` |
| Delete | `DELETE /{resource}/{id}` |

### 3. No Content-Range, but a count route

If your backend sends no `Content-Range` but has a `GET /{resource}/count` route that returns `{count}`, bind [CountRestDataProvider](../../extensions/count-provider) instead. Nothing else changes.

### 4. A different list contract

Subclass the provider and override `getList`. The example reads `page` and `per_page` and returns `{items, total}`. It does not send sort or filter, so add them to the query yourself.

Create `src/providers/shop-data.provider.ts`:

```ts
import { DefaultRestDataProvider, type IResponseSchema } from '@venizia/ardor';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import type { GetListResult, RaRecord } from 'ra-core';

// Lists come from `GET /{resource}?page=1&per_page=10` as `{ "items": [], "total": 0 }`.
export class ShopDataProvider extends DefaultRestDataProvider {
  override async getList<RecordType extends RaRecord = RaRecord>(
    opts: Parameters<DefaultRestDataProvider['getList']>[0],
  ) {
    const { resource, params } = opts;
    const answer: IResponseSchema<GetListResult<RecordType>> = {
      parse: (body) => {
        if (
          typeof body !== 'object' ||
          body === null ||
          !('items' in body) ||
          !Array.isArray(body.items) ||
          !('total' in body) ||
          typeof body.total !== 'number'
        ) {
          throw getError({ message: '[getList] the answer holds no items and total' });
        }

        return { data: body.items, total: body.total };
      },
    };

    const query: Record<string, unknown> = { page: params.pagination?.page };

    query['per_page'] = params.pagination?.perPage;

    const response = await this.send({
      resource,
      params: {
        method: HTTP.Methods.GET,
        query,
        signal: params.signal,
      },
      schema: answer,
    });

    return response.data;
  }
}
```

### 5. Bind it in the application

```ts no-check
// src/application.ts, inside the Application class. Import ShopDataProvider, and BindingScopes
// from '@venizia/ignis-inversion' and CoreBindings from '@venizia/ardor'.
// ...
bindContext(): void {
  this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    .toProvider(ShopDataProvider)
    .setScope(BindingScopes.SINGLETON);
}
```

Override the other methods the same way when your backend differs: `update` sends `PATCH`, not `PUT`.

## What you should see

- Lists load with your backend's rows.
- The list shows the total from your backend.

## Common errors

| What you see | Cause and fix |
|---|---|
| Total equals the page size | Send `Content-Range`. Across origins, also send `Access-Control-Expose-Headers: Content-Range`. |
| Update returns 404 or 405 | The backend expects `PUT`. Override `update`. |
| A schema mismatch error (502) | The answer is not the shape the parse step expects. |
| Requests carry no token on the preset app | Expected. Its `noAuth` regex matches every path and sign-in is off. See [Add Sign-In](../tutorials/add-sign-in). |

## Related

- [REST data provider](../../references/data-provider)
- [Count Provider](../../extensions/count-provider)
- [Add Sign-In](../tutorials/add-sign-in)
