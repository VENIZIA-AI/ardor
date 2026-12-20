import 'reflect-metadata';

import { hostInstances, isQuietHost, sessionProbe } from '#src/shared-session';
import {
  ApplicationContext,
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  DefaultAuthProvider,
  type DefaultAuthService,
  englishMessages,
  ForeignComponent,
  ForeignHostProvider,
  type IApplicationInfo,
  type IAuthProvider,
  type IDataProvider,
  IPCComponent,
  type TArtifactIndexInput,
  type TSessionClearReason,
} from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BindingScopes, getError } from '@venizia/ignis-inversion';
import { useGetList } from 'ra-core';
import { createRoot } from 'react-dom/client';
import { Link } from 'react-router-dom';

class ProbeAuthProvider extends DefaultAuthProvider {
  protected override onSessionStarted(): void {
    sessionProbe.started += 1;
  }

  protected override onSessionCleared(opts: { reason: TSessionClearReason }): void {
    sessionProbe.cleared.push(opts.reason);
  }
}

class SharedHostApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shared-host', version: '0.0.0', description: 'A host that shares its instances' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({
      url: '/api',
      headers: { 'x-merchant': 'm-1' },
      noAuth: { paths: ['/auth/sign-in', '/auth/refresh'] },
      authRecovery: { refreshTokenPath: '/auth/refresh' },
    });
    this.bind({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }).toValue({ use: true });
    this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
      i18nSources: { en: englishMessages },
      languages: [{ locale: 'en', name: 'English' }],
    });
    this.bind({ key: CoreBindings.DEFAULT_AUTH_PROVIDER })
      .toProvider(ProbeAuthProvider)
      .setScope(BindingScopes.SINGLETON);
    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: {
        remotes: () => {
          return [{ name: 'charge', load: () => import('#src/shared-charge') }];
        },
        fallback: { loading: 'Loading the charge remote' },
      },
    });
  }
}

const HostLinks = (props: { count?: number }) => {
  return (
    <section data-testid="host-home">
      <h2>Host home</h2>
      <p data-testid="host-count">{props.count ?? 'none'}</p>
      <Link to="/inventory/charge/charges">Charges</Link>
    </section>
  );
};

const HostHome = () => {
  const { data } = useGetList('things', { pagination: { page: 1, perPage: 5 } });

  return <HostLinks count={data?.length} />;
};

const HostLogin = () => {
  return <section data-testid="host-login">Host sign-in page</section>;
};

const ChargePage = () => {
  return <ForeignOutlet remote="charge" basePath="/inventory/charge" />;
};

const application = new SharedHostApplication();

await application.start();

const authService = application.get<DefaultAuthService>({ key: CoreBindings.DEFAULT_AUTH_SERVICE });
const dataProvider = application.get<IDataProvider>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });
const authProvider = application.get<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });

Object.assign(hostInstances, { authService, dataProvider, authProvider });

Reflect.set(window, '__host', {
  probe: sessionProbe,
  authService,
  authProvider,
  signIn: () => {
    return authProvider.login({ username: 'user', password: 'secret' });
  },
  signOut: () => {
    return authProvider.logout({});
  },
  fetchThings: () => {
    return dataProvider.getList('things', { pagination: { page: 1, perPage: 5 } });
  },
  setMerchant: (merchant: string) => {
    dataProvider.getNetworkService().setHeaders({ headers: { 'x-merchant': merchant } });
  },
});

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[shared] The page has no #root element' });
}

createRoot(root).render(
  <ApplicationContext.Provider value={{ container: application, logger: null }}>
    <ForeignHostProvider>
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        requireAuth={!isQuietHost()}
        loginPage={HostLogin}
        resources={[{ name: 'home', list: isQuietHost() ? HostLinks : HostHome }]}
        routes={[{ path: 'inventory/charge/*', element: <ChargePage /> }]}
      />
    </ForeignHostProvider>
  </ApplicationContext.Provider>,
);
