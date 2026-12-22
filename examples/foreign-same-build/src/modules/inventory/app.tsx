import { type ReactElement, useState } from 'react';

import {
  type InventoryContract,
  ShellCommands,
  type ShellContract,
  ShellModules,
} from '#src/contract';
import { Draft } from '#src/modules/inventory/draft';
import { ModuleRouter } from '#src/modules/module-router';
import type { IForeignNavigation } from '@venizia/ardor/remote';
import { IPCChannelHook } from '@venizia/ardor/remote/react';
import { Link, redirect, type RouteObject, useParams } from 'react-router-dom';

const useShell = IPCChannelHook.create<{
  source: typeof InventoryContract;
  target: typeof ShellContract;
}>();

let mounts = 0;

const List = (): ReactElement => {
  const shell = useShell();

  return (
    <>
      <h2>Inventory list</h2>
      <Link to="/items/3">Open item 3</Link>
      <label>
        <input
          type="checkbox"
          onChange={(event) => {
            Draft.isDirty = event.target.checked;
          }}
        />
        Unsaved draft
      </label>
      <button
        type="button"
        onClick={() => {
          return shell.invoke({
            command: ShellCommands.NAVIGATE,
            args: { module: ShellModules.BILLING, path: '/invoices/7' },
          });
        }}
      >
        Open billing invoice 7 through the shell
      </button>
      <button
        type="button"
        onClick={() => {
          return shell.invoke({
            command: ShellCommands.NAVIGATE,
            args: { module: ShellModules.SETTINGS, path: '' },
          });
        }}
      >
        Open the shell settings
      </button>
    </>
  );
};

const Item = (): ReactElement => {
  const { id } = useParams();

  return (
    <>
      <h2>Inventory item {id}</h2>
      <Link to="/">Back to the inventory list</Link>
    </>
  );
};

const routes: RouteObject[] = [
  { path: '/', element: <List /> },
  { path: '/items/:id', element: <Item /> },
  {
    path: '/home',
    loader: () => {
      return redirect('/');
    },
  },
];

export const InventoryApp = (props: {
  basePath: string;
  navigation?: IForeignNavigation;
}): ReactElement => {
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });

  return (
    <section data-module="inventory">
      <p>Mount {mount} of inventory</p>
      <ModuleRouter basePath={props.basePath} navigation={props.navigation} routes={routes} />
    </section>
  );
};
