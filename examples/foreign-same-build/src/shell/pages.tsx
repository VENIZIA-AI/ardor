import { type ReactElement, useEffect, useState } from 'react';

import { ForeignHostProvider } from '@venizia/ardor';
import { ForeignChannelHook, ForeignOutlet } from '@venizia/ardor/host';
import { Link, Outlet, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';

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
          <Link to={`/merchant/${merchantId}/inventory/home`}>
            Shell link to the inventory home
          </Link>{' '}
          <Link to={`/merchant/${merchantId}/admin/items/2`}>Shell link to admin item 2</Link>{' '}
          <Link to="/merchant/m-2/inventory/items/3">Switch to merchant m-2</Link>
        </nav>
        <p>Merchant: {merchantId}</p>
        <p>Shell route: {location.pathname}</p>
        <Outlet />
      </main>
    </ForeignHostProvider>
  );
};

/**
 * Shows one module. `basePath` is the fixed part of the route that the module's own router uses as its basename; the
 * router's `location` and `navigate` keep the module and the address bar on one route. A move out of the module asks it first.
 */
export const ModulePage = (props: { remote: string }): ReactElement => {
  const { merchantId = '' } = useParams();
  const channel = useModuleChannel();
  const [answer, setAnswer] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = `/merchant/${merchantId}/${props.remote}`;
  const blocker = useBlocker(({ nextLocation }) => {
    return !`${nextLocation.pathname}/`.startsWith(`${basePath}/`);
  });
  const other = props.remote === 'inventory' ? 'billing' : 'inventory';

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return undefined;
    }

    const controller = new AbortController();

    channel
      .checkLeave({ signal: controller.signal })
      .then(({ isAllowed }) => {
        if (controller.signal.aborted) {
          return;
        }

        if (isAllowed) {
          blocker.proceed();
        } else {
          setAnswer('the module has unsaved changes');
          blocker.reset();
        }
      })
      .catch((error: unknown) => {
        setAnswer(`error ${codeOf(error)}`);
      });

    return () => {
      controller.abort();
    };
  }, [blocker, channel]);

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
        location={location}
        navigate={navigate}
        channel={channel}
      />
    </section>
  );
};

export const SettingsPage = (): ReactElement => {
  return <h2>Shell settings</h2>;
};
