---
title: A list with filters, sorting and pagination
description: Build a products list page with a name search, sortable columns and page buttons.
---

# A list with filters, sorting and pagination

You need an app from the VULCAN preset ([Create a Project](../get-started/create-a-project)) and a `products` resource on your API.

## 1. Create the page

Create `src/pages/products/product-list.tsx`. `ListBase` loads the data, and `useListContext` gives the rows plus `setFilters`, `setSort`, and `setPage`. The filter uses the IGNIS `ilike` operator (contains, ignoring case).

```tsx
import { ListBase, useListContext } from 'ra-core';

interface IProduct {
  id: number;
  name: string;
  price: number;
}

const ProductTable = () => {
  const { data, total, isPending, page, perPage, setPage, sort, setSort, setFilters } =
    useListContext<IProduct>();
  const pages = Math.max(1, Math.ceil((total ?? 0) / perPage));

  const toggleSort = (field: string) => {
    return setSort({ field, order: sort.field === field && sort.order === 'ASC' ? 'DESC' : 'ASC' });
  };

  return (
    <section>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get('name') ?? '');
          setFilters(name ? { name: { ilike: `%${name}%` } } : {});
        }}
      >
        <input name="name" placeholder="Name contains" />
        <button type="submit">Search</button>
      </form>

      {isPending ? (
        <p>Loading</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>
                <button type="button" onClick={() => { return toggleSort('name'); }}>
                  Name
                </button>
              </th>
              <th>
                <button type="button" onClick={() => { return toggleSort('price'); }}>
                  Price
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((product) => {
              return (
                <tr key={product.id}>
                  <td>{product.name}</td>
                  <td>{product.price}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <button type="button" disabled={page <= 1} onClick={() => { return setPage(page - 1); }}>
        Previous
      </button>
      <span>
        {page} / {pages}
      </span>
      <button type="button" disabled={page >= pages} onClick={() => { return setPage(page + 1); }}>
        Next
      </button>
    </section>
  );
};

export const ProductListPage = () => {
  return (
    <ListBase resource="products" perPage={10} sort={{ field: 'name', order: 'ASC' }}>
      <ProductTable />
    </ListBase>
  );
};
```

## 2. Register the page

Add `list: ProductListPage` to the `products` resource in `src/main.tsx` (keep existing screens such as `create`):

```tsx no-check
// ... src/main.tsx
<ArdorApplication
  container={application}
  suspense={<p>Loading</p>}
  resources={[{ name: 'products', list: ProductListPage }]}
/>
```

Open `#/products`. The browser sends `GET /api/products` with `order: ["name ASC"]` and `limit: 10`. Search sets `where.name.ilike` and resets to page 1, Next updates `skip`, and the URL keeps the view state across reloads.

## Common errors

| What you see | Cause and fix |
| --- | --- |
| The total equals the page size | Send `Content-Range: records 0-9/27`. Across origins, list it in `Access-Control-Expose-Headers`. |
| 422 or an error on search | Your backend lacks `ilike` or a `name` column. Send the filter your backend accepts. |

## Related

- [Build an admin](../tutorials/build-an-admin)
- [REST data provider](../../references/data-provider)
- [Point the admin at your own API](./your-own-api)
