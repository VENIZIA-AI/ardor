---
title: Build an Admin Interface
description: Build a complete list, create, edit, and delete admin interface for a resource served by an IGNIS REST API using ARDOR and ra-core.
---

# Build an Admin Interface

To build a CRUD administrative interface for an IGNIS REST API, declare a resource mapping `list`, `create`, and `edit` views to `ra-core` controller components and pass it to `ArdorApplication`.

```tsx
import type { ComponentType } from 'react';
import type { ResourceProps } from 'ra-core';

declare const ProductListPage: ComponentType;

declare const ProductCreatePage: ComponentType;

declare const ProductEditPage: ComponentType;

export const resources: Array<ResourceProps> = [
  {
    name: 'products',
    list: ProductListPage,
    create: ProductCreatePage,
    edit: ProductEditPage,
  },
];
```

The `resources` prop registers hash routes: `list` at `#/products`, `create` at `#/products/create`, and `edit` at `#/products/:id`.

## REST Data Provider Contract

`DefaultRestDataProvider` sends `getList` and `getOne` as `GET`, `create` as `POST`, `update` as `PATCH` and `delete` as `DELETE`, on `/api/products` and `/api/products/:id`. A list takes its total from the `Content-Range` header, such as `records 0-9/27`; without it, the total is the number of rows returned. The query and header rules of each method are in [HTTP request and response mapping](../../references/data-provider#http-request-and-response-mapping).

## Step 1: Configure Providers

`BaseArdorApplication` binds the data, auth and i18n providers, so the configuration class binds only their options. An app from the VULCAN preset already has `src/configurations/admin.configuration.ts` with these two options: keep it, because it also reads the API address from `VITE_API_URL` and its test checks that. Without the preset, create the file:

```ts
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
  type TAuthProviderOptions,
} from '@venizia/ardor';

@configuration()
export class AdminConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { regex: /./ } };
  }

  @provide({ key: CoreBindings.AUTH_PROVIDER_OPTIONS })
  authProviderOptions(): TAuthProviderOptions {
    return { use: false };
  }
}
```

`@configuration()` marks the class. An app from the preset registers it, because `src/application.ts` returns `AutoArtifacts` from `artifacts()`; step 5 shows that file. `noAuth: { regex: /./ }` sends requests without `Authorization`, and `{ use: false }` keeps all routes public. The i18n provider needs no options for English; [Add a language](./add-a-language) binds more. See [Configuration](../core-concepts/configuration).

## Step 2: Build the List View

Create `src/types/product.ts`, the shape every page below shares:

```ts
export interface IProduct {
  id: number;
  name: string;
  price: number;
}
```

Then create `src/pages/products/product-list.tsx`:

```tsx no-check
// ... '#src/types/product' is the file above.
import { ListBase, useListContext } from 'ra-core';

import type { IProduct } from '#src/types/product';

export const ProductListView = () => {
  const { data, total, isPending } = useListContext<IProduct>();

  if (isPending) {
    return <p>Loading products...</p>;
  }

  return (
    <section>
      <header>
        <h2>Products ({total ?? 0})</h2>
        <a href="#/products/create">Create Product</a>
      </header>
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Name</th>
            <th>Price</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map((product) => {
            return (
              <tr key={product.id}>
                <td>{product.id}</td>
                <td>{product.name}</td>
                <td>${product.price}</td>
                <td>
                  <a href={`#/products/${product.id}`}>Edit</a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
};

export const ProductListPage = () => {
  return (
    <ListBase<IProduct> resource="products" perPage={10} sort={{ field: 'name', order: 'ASC' }}>
      <ProductListView />
    </ListBase>
  );
};
```

`ListBase` initializes `ListContext`, requesting 10 records sorted by `name ASC` via `getList`.

## Step 3: Build the Create View

Create `src/pages/products/product-create.tsx`:

```tsx no-check
// ... '#src/types/product' is the file of step 2.
import { useState, type FormEvent } from 'react';
import { CreateBase, useCreateContext } from 'ra-core';

import type { IProduct } from '#src/types/product';

export const ProductCreateForm = () => {
  const { save, saving } = useCreateContext<IProduct>();
  const [name, setName] = useState('');
  const [price, setPrice] = useState(0);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (save) {
      await save({ name, price });
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2>Create Product</h2>
      <label>
        Product Name
        <input
          type="text"
          value={name}
          onChange={(event) => {
            return setName(event.target.value);
          }}
          required
        />
      </label>
      <label>
        Price
        <input
          type="number"
          value={price}
          onChange={(event) => {
            return setPrice(Number(event.target.value));
          }}
          required
        />
      </label>
      <button type="submit" disabled={saving}>
        {saving ? 'Saving...' : 'Save Product'}
      </button>
    </form>
  );
};

export const ProductCreatePage = () => {
  return (
    <CreateBase resource="products" redirect="list">
      <ProductCreateForm />
    </CreateBase>
  );
};
```

`CreateBase` initializes `CreateContext`, and `redirect="list"` returns to `#/products` after creation.

## Step 4: Build the Edit View with Delete Action

Create `src/pages/products/product-edit.tsx`:

```tsx no-check
// ... '#src/types/product' is the file of step 2.
import { useEffect, useState, type FormEvent } from 'react';
import { EditBase, useDeleteController, useEditContext } from 'ra-core';

import type { IProduct } from '#src/types/product';

export const ProductEditForm = () => {
  const { record, isPending, save, saving } = useEditContext<IProduct>();
  const [name, setName] = useState('');
  const [price, setPrice] = useState(0);

  const { isPending: isDeleting, handleDelete } = useDeleteController({
    record,
    resource: 'products',
    redirect: 'list',
  });

  useEffect(() => {
    if (record) {
      setName(record.name ?? '');
      setPrice(record.price ?? 0);
    }
  }, [record]);

  if (isPending || !record) {
    return <p>Loading product...</p>;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (save) {
      await save({ ...record, name, price });
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <h2>Edit Product #{record.id}</h2>
      <label>
        Product Name
        <input
          type="text"
          value={name}
          onChange={(event) => {
            return setName(event.target.value);
          }}
          required
        />
      </label>
      <label>
        Price
        <input
          type="number"
          value={price}
          onChange={(event) => {
            return setPrice(Number(event.target.value));
          }}
          required
        />
      </label>
      <div>
        <button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Update Product'}
        </button>
        <button type="button" onClick={handleDelete} disabled={isDeleting}>
          {isDeleting ? 'Deleting...' : 'Delete'}
        </button>
      </div>
    </form>
  );
};

export const ProductEditPage = () => {
  return (
    <EditBase resource="products" redirect="list">
      <ProductEditForm />
    </EditBase>
  );
};
```

`EditBase` supplies `EditContext` from `getOne`, and `useDeleteController` handles record removal.

## Step 5: Register the Resource and Start the App

Add the pages to the `resources` prop of `ArdorApplication` in `src/main.tsx`. The application class stays as the preset made it: `src/application.ts` returns `[AutoArtifacts]` from `artifacts()`, which registers the configuration of step 1.

```tsx no-check
// ... the pages are the files of steps 2 to 4, and '#src/application' is the preset's file.
import 'reflect-metadata';

import { ArdorApplication } from '@venizia/ardor';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';

import { Application } from '#src/application';
import { ProductCreatePage } from '#src/pages/products/product-create';
import { ProductEditPage } from '#src/pages/products/product-edit';
import { ProductListPage } from '#src/pages/products/product-list';

const application = new Application();

await application.start();

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[main] The page has no #root element' });
}

createRoot(root).render(
  <ArdorApplication
    container={application}
    suspense={<p>Loading</p>}
    resources={[
      { name: 'products', list: ProductListPage, create: ProductCreatePage, edit: ProductEditPage },
    ]}
  />,
);
```

`start()` registers and binds everything, so `await` it before `createRoot`. Keep the stylesheet import and the `dashboard` prop of the preset's `main.tsx` if you want them.

## Common Pitfalls

- **Total equals page size**: The backend is missing the `Content-Range` header. `DefaultRestDataProvider` falls back to `data.length`. Ensure the API returns `Content-Range: records 0-9/27` and includes `Access-Control-Expose-Headers: Content-Range` for cross-origin requests.
- **Form updates return 404 or 405**: The backend expects `PUT /api/products/:id`. ARDOR uses `PATCH` for updates.
- **Blank page, `Binding key: @app/application/data/rest/default is not bounded in context!`**: `createRoot().render()` ran before `await application.start()` finished, so nothing is bound yet. Await `application.start()` before mounting the React tree.
- **`start()` throws `[ApplicationProvider.assertConfigured] '@app/application/options/rest/data' is not bound`**: the application has no `REST_DATA_PROVIDER_OPTIONS`. Bind it in a `@configuration()` class, as in step 1, and check that `artifacts()` registers that class.
- **Accidental sign-in redirects**: For an open admin, bind `{ use: false }` for the auth options (or none) and omit `loginPage` on `ArdorApplication`.

## Related

- [Quickstart](../get-started/5-minute-quickstart)
- [Add Sign-in](./add-sign-in)
- [Configuration](../core-concepts/configuration)
- [REST data provider](../../references/data-provider)
