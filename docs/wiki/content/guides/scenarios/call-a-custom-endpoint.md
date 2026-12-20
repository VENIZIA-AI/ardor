---
title: Call a custom endpoint
description: Call a route that is not CRUD with dataProvider.send and get a typed answer.
---

# Call a custom endpoint

**Goal:** call a route that is not CRUD, here `POST /api/products/reprice` with the body `{ "percent": 5 }`, which returns `{ "updated": 12 }`, and get a typed answer.

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a backend with that route. There is nothing to install.

## Steps

### 1. Call the route from a component

`dataProvider.send` sends through the data provider, so the request gets the same base URL, token, headers and 401 refresh as every list and form. Create `src/pages/reprice-button.tsx`:

```tsx
import { type IDataProvider, type IResponseSchema, useUntypedTranslate } from '@venizia/ardor';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { useMutation } from '@tanstack/react-query';
import { useDataProvider } from 'ra-core';

// Checks the answer and types it. A zod schema works here too.
const REPRICE_ANSWER: IResponseSchema<{ updated: number }> = {
  parse: (data) => {
    if (
      typeof data !== 'object' ||
      data === null ||
      !('updated' in data) ||
      typeof data.updated !== 'number'
    ) {
      throw getError({ message: '[reprice] the answer holds no updated count' });
    }

    return { updated: data.updated };
  },
};

export const RepriceButton = () => {
  const dataProvider = useDataProvider<IDataProvider>();
  const translate = useUntypedTranslate();
  const reprice = useMutation({
    mutationFn: () => {
      return dataProvider.send({
        resource: 'products/reprice',
        params: { method: HTTP.Methods.POST, payload: { data: { percent: 5 } } },
        schema: REPRICE_ANSWER,
      });
    },
  });

  return (
    <div>
      <button
        type="button"
        disabled={reprice.isPending}
        onClick={() => {
          return reprice.mutate();
        }}
      >
        Raise prices 5%
      </button>
      {/* send resolves { data }, so the parsed answer is in data.data. */}
      {reprice.isSuccess ? <p>{reprice.data.data.updated} updated</p> : null}
      {reprice.isError ? <p role="alert">{translate(reprice.error.message)}</p> : null}
    </div>
  );
};
```

### 2. Show it

Render `<RepriceButton />` in a page of your app, for example in `src/pages/home.tsx`.

## What you should see

- One request, `POST /api/products/reprice`, with the body `{"percent":5}`.
- The button is disabled while the request runs.
- Then the count under it, such as `12 updated`.

## Common errors

| What you see | Cause and fix |
| --- | --- |
| The server's message under the button (status below 500) | The server refused the request. `send` rejects with its message, arguments filled in |
| A general HTTP error message (status 500 or higher) | The server failed. The server's text is in `error.cause` |
| A schema mismatch error (502, `core.fetch.schema_mismatch`) | The answer is not what `parse` accepts. Fix the schema or the server |
| `[send] Invalid http method to send request!` | `params.method` is missing |

## Related

- [REST data provider](../../references/data-provider): `send`, aborting a request, how errors are built
- [A route beside the CRUD ones](../../best-practices/services#a-route-beside-the-crud-ones): when the resource already has an `HTTPRepository`
- [useNotifyError](../../references/hooks#usenotifyerror): a notification instead of inline text, in a layout that renders notifications
