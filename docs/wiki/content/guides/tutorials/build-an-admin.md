---
title: Build an Admin Interface
description: Build a complete list, create, edit, and delete admin interface for a resource served by an IGNIS REST API using ARDOR and ra-core.
---

# Build an Admin Interface

Pass a `resources` array mapping `list`, `create`, and `edit` views to `ArdorApplication`. Those entries register hash routes at `#/products`, `#/products/create`, and `#/products/:id`.

## REST Data Provider Contract

`DefaultRestDataProvider` uses `GET` for `getList` and `getOne`, `POST` for `create`, `PATCH` for `update`, and `DELETE` for `delete`. List totals come from the `Content-Range` header (falling back to `data.length` when absent). See [HTTP request and response mapping](../../references/data-provider#http-request-and-response-mapping).

## Step 1: Configure Providers

An app from the VULCAN preset already includes `src/configurations/admin.configuration.ts` reading `VITE_API_URL`. Keep it if you use the preset. Otherwise, create it:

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

`noAuth: { regex: /./ }` and `{ use: false }` keep all routes public. See [Configuration](../core-concepts/configuration) and [Add a language](./add-a-language).

## Step 2: Build the List View

Create `src/types/product.ts`:

```ts
export interface IProduct {
  id: number;
  name: string;
  price: number;
}
```

Create `src/pages/products/product-list.tsx`:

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

## Step 4: Build the Edit and Delete View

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

## Step 5: Register the Resource and Start the App

Await `application.start()` before rendering `ArdorApplication` in `src/main.tsx` (`src/application.ts` returns `[AutoArtifacts]` from `artifacts()`):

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

## Common Pitfalls

- **Total equals page size:** The backend omitted `Content-Range` (or `Access-Control-Expose-Headers: Content-Range` on cross-origin responses).
- **Updates return 404 or 405:** ARDOR sends `PATCH /api/products/:id`, not `PUT`.
- **`Binding key: @app/application/data/rest/default is not bounded in context!`:** `createRoot().render()` ran before `await application.start()` completed.
- **`[ApplicationProvider.assertConfigured] '@app/application/options/rest/data' is not bound`:** Bind `REST_DATA_PROVIDER_OPTIONS` in a registered `@configuration()` class.
- **Unexpected sign-in redirects:** Bind `{ use: false }` for `AUTH_PROVIDER_OPTIONS` (or omit it when using the default auth provider) and omit `loginPage`.

## Related

- [Quickstart](../get-started/5-minute-quickstart)
- [Add Sign-in](./add-sign-in)
- [REST data provider](../../references/data-provider)
