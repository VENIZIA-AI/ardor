import { type ReactElement, useEffect, useState } from 'react';

import { type INavigation, readBridge, syncRoute } from '#src/bridge/navigation';
import { BridgeRouter } from '#src/bridge/router';
import {
  type InventoryContract,
  ShellCommands,
  type ShellContract,
  ShellModules,
} from '#src/contract';
import { IPCChannelHook } from '@venizia/ardor/remote/react';
import {
  createHashRouter,
  createMemoryRouter,
  Link,
  Route,
  RouterProvider,
  Routes,
  useParams,
} from 'react-router-dom';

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

const routes = [
  { path: '/', element: <List /> },
  { path: '/items/:id', element: <Item /> },
];

const OwnRouter = (props: { basePath: string }): ReactElement => {
  const [router] = useState(() => {
    return createHashRouter(routes, { basename: props.basePath });
  });

  useEffect(() => {
    return () => {
      router.dispose();
    };
  }, [router]);

  return <RouterProvider router={router} />;
};

/** Shape B: a memory data router, kept in step with the host by `syncRoute`. */
const SyncedRouter = (props: { basePath: string; navigation: INavigation }): ReactElement => {
  const { basePath, navigation } = props;
  const [router] = useState(() => {
    return createMemoryRouter(routes, {
      basename: basePath,
      initialEntries: [`${basePath}${navigation.path}`],
    });
  });

  useEffect(() => {
    const stop = syncRoute({ navigation, router });

    return () => {
      stop();
      router.dispose();
    };
  }, [router, navigation]);

  return <RouterProvider router={router} />;
};

export const InventoryApp = (props: {
  basePath: string;
  props?: Record<string, unknown>;
}): ReactElement => {
  const [mount] = useState(() => {
    mounts += 1;

    return mounts;
  });
  const { navigation, shape } = readBridge(props.props);

  return (
    <section data-module="inventory">
      <p>Mount {mount} of inventory</p>
      {navigation && shape === 'A' ? (
        <BridgeRouter navigation={navigation} basePath={props.basePath}>
          <Routes>
            <Route path="/" element={<List />} />
            <Route path="/items/:id" element={<Item />} />
          </Routes>
        </BridgeRouter>
      ) : navigation && shape === 'B' ? (
        <SyncedRouter basePath={props.basePath} navigation={navigation} />
      ) : (
        <OwnRouter basePath={props.basePath} />
      )}
    </section>
  );
};
