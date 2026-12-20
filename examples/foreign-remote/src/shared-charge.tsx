import 'reflect-metadata';

import { requireHost } from '#src/shared-session';
import {
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  DefaultRestDataProvider,
  englishMessages,
  type IApplicationInfo,
  type IAuthProvider,
  type IDataProvider,
  type DefaultAuthService,
  type DefaultNetworkRequestService,
} from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { BindingScopes } from '@venizia/ignis-inversion';
import { useGetList } from 'ra-core';
import { createRoot } from 'react-dom/client';
import { createHashRouter, Link, RouterProvider } from 'react-router-dom';

/** The remote's own data provider, on the host's request service: the host's base URL, headers and refresh. */
class SharedRestDataProvider extends DefaultRestDataProvider {
  protected override createNetworkService(): DefaultNetworkRequestService {
    return requireHost().dataProvider.getNetworkService();
  }
}

export class ChargeApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shared-charge', version: '0.0.0', description: 'A remote on the host instances' };
  }

  bindContext(): void {
    const host = requireHost();

    this.bind({ key: CoreBindings.DEFAULT_AUTH_SERVICE }).toValue(host.authService);
    this.bind({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }).toValue({ use: true });
    this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }).toValue(host.authProvider);
    // The remote's own options: its base URL is never used, the host's request service sends.
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/charge-api' });
    this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
      .toProvider(SharedRestDataProvider)
      .setScope(BindingScopes.SINGLETON);
    this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
      i18nSources: { en: englishMessages },
      languages: [{ locale: 'en', name: 'English' }],
    });
  }
}

const ChargeList = () => {
  const { data, refetch } = useGetList('charges', { pagination: { page: 1, perPage: 5 } });

  Reflect.set(window, '__remoteRefetch', refetch);

  return (
    <section data-testid="charge-list">
      <h2>Charges (shared remote)</h2>
      <p data-testid="charge-count">{data?.length ?? 'none'}</p>
      <Link to="/charges">Reload</Link>
    </section>
  );
};

const ChargeLogin = () => {
  return <section data-testid="remote-login">Remote sign-in page</section>;
};

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  createApplication: () => {
    return new ChargeApplication();
  },
  render: ({ application, container, basePath }) => {
    const host = requireHost();
    const authService = application.get<DefaultAuthService>({ key: CoreBindings.DEFAULT_AUTH_SERVICE });
    const dataProvider = application.get<IDataProvider>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });
    const authProvider = application.get<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });
    const heard: Array<{ isExternal: boolean; hasToken: boolean }> = [];
    const stop = authService.subscribe({
      listener: ({ isExternal }) => {
        heard.push({ isExternal, hasToken: authService.getAuth()?.value !== undefined });
      },
    });

    Reflect.set(window, '__remote', {
      heard,
      isSameAuthService: authService === host.authService,
      isSameAuthProvider: authProvider === host.authProvider,
      isSameRequestService:
        dataProvider.getNetworkService() === host.dataProvider.getNetworkService(),
      fetchCharges: () => {
        return dataProvider.getList('charges', { pagination: { page: 1, perPage: 5 } });
      },
    });

    const root = createRoot(container);
    const shell = (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        requireAuth
        loginPage={ChargeLogin}
        resources={[{ name: 'charges', list: ChargeList }]}
      />
    );
    const router = createHashRouter([{ path: '*', element: shell }], { basename: basePath });

    root.render(<RouterProvider router={router} />);

    return () => {
      stop();
      root.unmount();
      router.dispose();
    };
  },
});
