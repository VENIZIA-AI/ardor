import { type ReactElement, useState } from 'react';

import { ModuleRouter } from '#src/modules/module-router';
import { type AbstractArdorApplication, ArdorApplication } from '@venizia/ardor';
import type { IForeignNavigation } from '@venizia/ardor/remote';
import { getError } from '@venizia/ignis-helpers/core';
import { type DataProvider, EditBase, Form, ListBase, useInput, useListContext } from 'ra-core';
import { Link, type RouteObject } from 'react-router-dom';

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
  const [saved, setSaved] = useState(0);

  return (
    <EditBase
      resource="items"
      redirect={false}
      mutationMode="pessimistic"
      mutationOptions={{
        onSuccess: () => {
          setSaved(saved + 1);
        },
      }}
    >
      <h2>Edit item</h2>
      <Form warnWhenUnsavedChanges>
        <NameInput />
        <button type="submit">Save</button>
      </Form>
      <p>Saved items: {saved}</p>
      <Link to="/items">Back to the item list</Link>
    </EditBase>
  );
};

let mounts = 0;

/** `ArdorApplication` makes no router of its own inside a data router, which the unsaved-changes check of a form needs. */
export const AdminApp = (props: {
  application: AbstractArdorApplication;
  basePath: string;
  navigation?: IForeignNavigation;
}): ReactElement => {
  const { application, basePath, navigation } = props;
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });
  const [routes] = useState((): RouteObject[] => {
    return [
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
    ];
  });

  return (
    <section data-module="admin">
      <p>Mount {mount} of admin</p>
      <ModuleRouter basePath={basePath} navigation={navigation} routes={routes} />
    </section>
  );
};
