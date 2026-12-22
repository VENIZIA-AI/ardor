import { type ReactElement, useEffect, useState } from 'react';

import { type AbstractArdorApplication, ArdorApplication } from '@venizia/ardor';
import { getError } from '@venizia/ignis-helpers/core';
import { type DataProvider, EditBase, Form, ListBase, useInput, useListContext } from 'ra-core';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';

interface IItem {
  id: number;
  name: string;
  color: string;
}

// A fake database: the data provider's generic records are not known to the compiler, so it holds them untyped.
// oxlint-disable-next-line typescript/no-explicit-any
const items: any[] = [
  { id: 1, name: 'Apple', color: 'red' },
  { id: 2, name: 'Sky', color: 'blue' },
  { id: 3, name: 'Rose', color: 'red' },
];

const unsupported = async (): Promise<never> => {
  throw getError({ message: 'Not in this example' });
};

const dataProvider: DataProvider = {
  getList: async (_resource, params) => {
    const color: unknown = params.filter?.color;
    const data = items.filter((item: IItem) => {
      return color === undefined || item.color === color;
    });

    return { data, total: data.length };
  },
  getOne: async (_resource, params) => {
    const found = items.find((item: IItem) => {
      return String(item.id) === String(params.id);
    });

    if (!found) {
      throw getError({ message: 'No such item' });
    }

    return { data: found };
  },
  getMany: unsupported,
  getManyReference: unsupported,
  create: unsupported,
  update: async (_resource, params) => {
    return { data: { ...params.previousData, ...params.data, id: params.id } };
  },
  updateMany: unsupported,
  delete: unsupported,
  deleteMany: unsupported,
};

const Rows = (): ReactElement => {
  const { data, total, setFilters } = useListContext<IItem>();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFilters({ color: 'red' }, {});
        }}
      >
        Filter red items
      </button>
      <p>Showing {total ?? 0} items</p>
      <ul>
        {(data ?? []).map((item) => {
          return (
            <li key={item.id}>
              <Link to={`/items/${item.id}`}>{item.name}</Link>
            </li>
          );
        })}
      </ul>
    </>
  );
};

const ItemList = (): ReactElement => {
  return (
    <ListBase resource="items" perPage={10}>
      <h2>Items</h2>
      <Rows />
    </ListBase>
  );
};

const NameInput = (): ReactElement => {
  const { field } = useInput({ source: 'name' });

  return (
    <label>
      Name
      <input {...field} value={field.value ?? ''} />
    </label>
  );
};

const ItemEdit = (): ReactElement => {
  return (
    <EditBase resource="items" redirect={false}>
      <h2>Edit item</h2>
      <Form warnWhenUnsavedChanges>
        <NameInput />
        <button type="submit">Save</button>
      </Form>
      <Link to="/items">Back to the item list</Link>
    </EditBase>
  );
};

let mounts = 0;

/** `ArdorApplication` makes no router of its own inside a data router, which the unsaved-changes check of a form needs. */
export const AdminApp = (props: {
  application: AbstractArdorApplication;
  basePath: string;
}): ReactElement => {
  const { application, basePath } = props;
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });
  const [router] = useState(() => {
    return createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <ArdorApplication
              container={application}
              suspense={<p>Loading the admin</p>}
              dataProvider={dataProvider}
              resources={[{ name: 'items', list: ItemList, edit: ItemEdit }]}
            />
          ),
        },
      ],
      { basename: basePath, initialEntries: [basePath] },
    );
  });

  useEffect(() => {
    return () => {
      router.dispose();
    };
  }, [router]);

  return (
    <section data-module="admin">
      <p>Mount {mount} of admin</p>
      <RouterProvider router={router} />
    </section>
  );
};
