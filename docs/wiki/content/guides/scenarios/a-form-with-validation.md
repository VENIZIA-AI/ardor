---
title: A form with validation and server errors
description: Build a create form that validates fields in the browser and shows the server's error.
---

# A form with validation and server errors

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a `products` resource on your API. ARDOR ships no form controls: ra-core runs the form, you write the inputs.

## 1. Write the page

Create `src/pages/products/product-create.tsx`. `useInput` validates each field, `Form` submits, `CreateBase` sends `POST /products` and redirects to the list. `mutationOptions.onError` receives the server error.

```tsx
import { Ardor, useUntypedTranslate } from '@venizia/ardor';
import { CreateBase, Form, minValue, required, useInput, ValidationError } from 'ra-core';
import { useState } from 'react';

const Field = (props: { source: string; label: string; type: 'text' | 'number' }) => {
  const { source, label, type } = props;
  const { id, field, fieldState } = useInput({
    source,
    validate: type === 'number' ? [required(), minValue(0)] : required(),
    parse: (value: string) => {
      return value === '' ? null : type === 'number' ? Number(value) : value;
    },
  });

  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} {...field} />
      {fieldState.error?.message ? (
        <p role="alert">
          <ValidationError error={fieldState.error.message} />
        </p>
      ) : null}
    </div>
  );
};

export const ProductCreatePage = () => {
  const translate = useUntypedTranslate();
  const logger = Ardor.useApplicationLogger();
  const [serverError, setServerError] = useState<string>();

  return (
    <CreateBase
      resource="products"
      redirect="list"
      mutationOptions={{
        onMutate: () => {
          return setServerError(undefined);
        },
        onError: (error: unknown) => {
          logger.error('[ProductCreatePage] create failed | error: %o', error);
          setServerError(error instanceof Error ? translate(error.message) : undefined);
        },
      }}
    >
      <Form>
        <Field source="name" label="Name" type="text" />
        <Field source="price" label="Price" type="number" />
        {serverError ? <p role="alert">{serverError}</p> : null}
        <button type="submit">Save</button>
      </Form>
    </CreateBase>
  );
};
```

## 2. Register it

Add `create: ProductCreatePage` to the `products` resource in `src/main.tsx` (keep existing screens such as `list`):

```tsx no-check
// ... src/main.tsx
<ArdorApplication
  container={application}
  suspense={<p>Loading</p>}
  resources={[{ name: 'products', create: ProductCreatePage }]}
/>
```

Open `#/products/create`. Empty submits send nothing, negative prices show the minimum message, server refusals render above the button, and success redirects to the [list page](./a-list-with-filters).

## Common errors

| What you see | Cause and fix |
| --- | --- |
| A general HTTP error message | Status 500 or higher. The original error (with the server's text) is in `error.cause`. |
| `useNotify` shows nothing | ra-core renders no notification UI. Show the error inline, as above, or render notifications in your layout. |
| A number arrives as text | Give `useInput` a `parse` function returning `Number`. |

## Related

- [Build an admin](../tutorials/build-an-admin)
- [A list with filters, sorting and pagination](./a-list-with-filters)
- [REST data provider](../../references/data-provider)
