---
title: Point the admin at your own API
description: Use the admin with your backend, IGNIS or not.
---

# Point the admin at your own API

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a backend.

## 1. Set the URL

The preset reads `VITE_API_URL` (default `/api`). In dev, `API_URL` in `.env` proxies `/api` to your backend.

## 2. Check the provider contract

An IGNIS backend already matches `DefaultRestDataProvider`. For other backends, see the full mapping in [HTTP request and response mapping](../../references/data-provider#http-request-and-response-mapping). Key surprises:

- Lists send `filter` as JSON (`where`, `order`, `limit`, `skip`) and read the total from `Content-Range`.
- Updates send `PATCH`, not `PUT`.
- Bulk updates and deletes send their `where` selector in the JSON body.

If your backend omits `Content-Range` but exposes `GET /{resource}/count` returning `{ count }`, bind [CountRestDataProvider](../../extensions/count-provider) instead.

## 3. Adapt a different list contract

Subclass `DefaultRestDataProvider` and override `getList`. This example sends `page` and `per_page` and expects `{ items, total }` (add sort and filter mapping yourself):

```ts
import { DefaultRestDataProvider, type IResponseSchema } from '@venizia/ardor';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import type { GetListResult, RaRecord } from 'ra-core';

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
      params: { method: HTTP.Methods.GET, query, signal: params.signal },
      schema: answer,
    });

    return response.data;
  }
}
```

## 4. Bind it as a singleton

```ts no-check
// ... src/application.ts, inside the Application class (import ShopDataProvider, BindingScopes, CoreBindings)
bindContext(): void {
  this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    .toProvider(ShopDataProvider)
    .setScope(BindingScopes.SINGLETON);
}
```

Override other methods (such as `update` for `PUT`) the same way.

## Common errors

| What you see | Cause and fix |
| --- | --- |
| Total equals page size | Send `Content-Range`. Across origins, expose it in `Access-Control-Expose-Headers`. |
| Update returns 404 or 405 | Backend expects `PUT`. Override `update`. |
| Schema mismatch error (502) | Response shape failed `parse`. |
| Requests carry no token on the preset app | Expected: its `noAuth` regex matches every path and sign-in is off. See [Add Sign-In](../tutorials/add-sign-in). |

## Related

- [REST data provider](../../references/data-provider)
- [Count Provider](../../extensions/count-provider)
- [Add Sign-In](../tutorials/add-sign-in)
