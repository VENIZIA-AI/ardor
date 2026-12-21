import { type ReactElement, useMemo, useState } from 'react';

import { useShellNavigation } from '#src/bridge/host';
import { ForeignHostProvider } from '@venizia/ardor';
import { ForeignChannelHook, ForeignOutlet } from '@venizia/ardor/host';
import { Link, Outlet, useLocation, useParams } from 'react-router-dom';

const useModuleChannel = ForeignChannelHook.create();

const codeOf = (error: unknown): string => {
  const normalized: unknown = Reflect.get(Object(error), 'normalized');
  const code: unknown = Reflect.get(Object(normalized), 'code');

  return typeof code === 'string' ? code : String(error);
};

/** The menu, the shell's own view of the route, and the provider whose `identity` remounts a module when the merchant changes. */
export const ShellLayout = (): ReactElement => {
  const { merchantId = '' } = useParams();
  const location = useLocation();

  return (
    <ForeignHostProvider
      identity={{ tenantId: merchantId, userId: 'u-1' }}
      fallback={{
        loading: <p>Loading the module</p>,
        error: ({ error, retry }) => {
          return (
            <div role="alert">
              <span>{error instanceof Error ? error.message : String(error)}</span>
              <button type="button" onClick={retry}>
                Retry the module
              </button>
            </div>
          );
        },
      }}
    >
      <main>
        <h1>ARDOR shell</h1>
        <nav>
          <Link to={`/merchant/${merchantId}/inventory`}>Inventory</Link>{' '}
          <Link to={`/merchant/${merchantId}/billing`}>Billing</Link>{' '}
          <Link to={`/merchant/${merchantId}/admin`}>Admin</Link>{' '}
          <Link to={`/merchant/${merchantId}/settings`}>Settings</Link>{' '}
          <Link to={`/merchant/${merchantId}/inventory/items/9`}>
            Shell link to inventory item 9
          </Link>{' '}
          <Link to="/merchant/m-2/inventory/items/3">Switch to merchant m-2</Link>
        </nav>
        <p>Merchant: {merchantId}</p>
        <p>Shell route: {location.pathname}</p>
        <Outlet />
      </main>
    </ForeignHostProvider>
  );
};

/** Shows one module. `basePath` is the fixed part of the route that the module's own router uses as its basename. */
export const ModulePage = (props: { remote: string }): ReactElement => {
  const { merchantId = '' } = useParams();
  const channel = useModuleChannel();
  const [answer, setAnswer] = useState('');
  const other = props.remote === 'inventory' ? 'billing' : 'inventory';
  const basePath = `/merchant/${merchantId}/${props.remote}`;
  const navigation = useShellNavigation({ basePath });
  const shape = new URLSearchParams(globalThis.location.search).get('shape') ?? undefined;
  const remoteProps = useMemo(() => {
    return { navigation, shape };
  }, [navigation, shape]);

  const ask = async (command: string): Promise<void> => {
    try {
      const result: unknown = await channel.invoke({ command });

      setAnswer(`count ${String(Reflect.get(Object(result), 'count'))}`);
    } catch (error) {
      setAnswer(`error ${codeOf(error)}`);
    }
  };

  return (
    <section>
      <button
        type="button"
        onClick={() => {
          return ask(`${props.remote}.count`);
        }}
      >
        Ask the {props.remote} module to count
      </button>
      <button
        type="button"
        onClick={() => {
          return ask(`${other}.count`);
        }}
      >
        Ask the {props.remote} module for the {other} count
      </button>
      <p>Answer: {answer}</p>
      <ForeignOutlet
        remote={props.remote}
        basePath={basePath}
        props={remoteProps}
        channel={channel}
      />
    </section>
  );
};

export const SettingsPage = (): ReactElement => {
  return <h2>Shell settings</h2>;
};
