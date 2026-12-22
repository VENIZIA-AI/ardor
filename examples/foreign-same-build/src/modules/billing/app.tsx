import { type ReactElement, useState } from 'react';

import {
  type BillingContract,
  ShellCommands,
  type ShellContract,
  ShellModules,
} from '#src/contract';
import { ModuleRouter } from '#src/modules/module-router';
import type { IForeignNavigation } from '@venizia/ardor/remote';
import { IPCChannelHook } from '@venizia/ardor/remote/react';
import { Link, type RouteObject, useParams } from 'react-router-dom';

const useShell = IPCChannelHook.create<{
  source: typeof BillingContract;
  target: typeof ShellContract;
}>();

let mounts = 0;

const List = (): ReactElement => {
  const shell = useShell();

  return (
    <>
      <h2>Billing list</h2>
      <Link to="/invoices/7">Open invoice 7</Link>
      <button
        type="button"
        onClick={() => {
          return shell.invoke({
            command: ShellCommands.NAVIGATE,
            args: { module: ShellModules.INVENTORY, path: '/items/5' },
          });
        }}
      >
        Open inventory item 5 through the shell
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
      <h2>Billing invoice {id}</h2>
      <Link to="/">Back to the billing list</Link>
    </>
  );
};

const routes: RouteObject[] = [
  { path: '/', element: <List /> },
  { path: '/invoices/:id', element: <Item /> },
];

export const BillingApp = (props: {
  basePath: string;
  navigation?: IForeignNavigation;
}): ReactElement => {
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });

  return (
    <section data-module="billing">
      <p>Mount {mount} of billing</p>
      <ModuleRouter basePath={props.basePath} navigation={props.navigation} routes={routes} />
    </section>
  );
};
