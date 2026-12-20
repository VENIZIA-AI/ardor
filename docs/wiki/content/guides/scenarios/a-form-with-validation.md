---
title: A form with validation and server errors
description: Build a create form that validates fields in the browser and shows the server's error.
---

# A form with validation and server errors

**Goal:** a create form that validates fields in the browser and shows the server's error.

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a `products` resource on your API. ARDOR ships no form controls: ra-core runs the form, you write the inputs.

## Steps

### 1. Write the page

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

### 2. Register it

Add the resource to `ArdorApplication` in `src/main.tsx`, and import the page (keep the screens it already has, such as `list`):

```tsx no-check
// src/main.tsx: give the application the resource.
// ...
<ArdorApplication
  container={application}
  resources={[{ name: 'products', create: ProductCreatePage }]}
/>
```

## What you should see

- Open `#/products/create`.
- An empty submit shows "Required" under each field and sends nothing.
- A negative price shows the minimum message.
- A server refusal appears above the button.
- On success the app goes to the list route (it needs a [list page](./a-list-with-filters)).

## Common errors

| What you see | Cause and fix |
|---|---|
| A general HTTP error message | Status 500 or higher. The server's text is in `error.cause`. |
| `useNotify` shows nothing | ra-core renders no notification UI. Show the error in your component, as here, or render notifications in your layout. |
| A number arrives as text | Give `useInput` a parse that returns `Number`. |

## Related

- [Build an admin](../tutorials/build-an-admin): create, edit and delete for one resource
- [A list with filters, sorting and pagination](./a-list-with-filters)
- [REST data provider](../../references/data-provider): how server errors are built
