---
title: Call a custom endpoint
description: Call a route that is not CRUD with dataProvider.send and get a typed answer.
---

# Call a custom endpoint

This example calls `POST /api/products/reprice` with `{ "percent": 5 }`, expects `{ "updated": 12 }`, and types the response. You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and that route on your backend.

## 1. Call the route from a component

`dataProvider.send` uses the same base URL, auth token, headers, and 401 refresh as CRUD calls. Create `src/pages/reprice-button.tsx`:

```tsx
import { useMutation } from '@tanstack/react-query';
import { type IDataProvider, type IResponseSchema, useUntypedTranslate } from '@venizia/ardor';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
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

Render `<RepriceButton />` in a page such as `src/pages/home.tsx`. Click it to send `POST /api/products/reprice` with `{"percent":5}` and display the returned count.

## Common errors

| What you see | Cause and fix |
| --- | --- |
| Server message under the button (status < 500) | The server refused the request; `send` rejects with its interpolated message. |
| General HTTP error message (status >= 500) | Server failure; the original error (with the server's text) is in `error.cause`. |
| Schema mismatch error (502, `core.fetch.schema_mismatch`) | The body failed `parse`. Fix the schema or server response. |
| `[send] Invalid http method to send request!` | `params.method` is missing. |

## Related

- [REST data provider](../../references/data-provider)
- [A route beside the CRUD ones](../../best-practices/services#a-route-beside-the-crud-ones)
- [useNotifyError](../../references/hooks#usenotifyerror)
