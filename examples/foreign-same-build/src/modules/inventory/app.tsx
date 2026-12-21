import { type ReactElement, useEffect, useState } from 'react';

import {
  type InventoryContract,
  ShellCommands,
  type ShellContract,
  ShellModules,
} from '#src/contract';
import { IPCChannelHook } from '@venizia/ardor/remote/react';
import { createHashRouter, Link, RouterProvider, useParams } from 'react-router-dom';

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

/**
 * The module's own routes: a hash router on the same hash as the shell's, with `basePath` as its basename. This is what
 * react-admin does when it is not inside a router, and a module is a separate React root, so it never is.
 */
export const InventoryApp = (props: { basePath: string }): ReactElement => {
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });
  const [router] = useState(() => {
    return createHashRouter(
      [
        { path: '/', element: <List /> },
        { path: '/items/:id', element: <Item /> },
      ],
      { basename: props.basePath },
    );
  });

  useEffect(() => {
    return () => {
      router.dispose();
    };
  }, [router]);

  return (
    <section data-module="inventory">
      <p>Mount {mount} of inventory</p>
      <RouterProvider router={router} />
    </section>
  );
};
