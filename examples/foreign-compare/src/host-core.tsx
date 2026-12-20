import 'reflect-metadata';

import { HostChargeService } from '#src/host/host-service';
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
  type IAuthTokenRecord,
  IPCComponent,
  type TArtifactIndexInput,
  type TFeature,
} from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';
import { Link } from 'react-router-dom';

/** What the host declares to a remote: values and functions, never its container. */
export interface IHostContract {
  baseURL: string;
  token(): IAuthTokenRecord | undefined;
  refresh(): Promise<boolean>;
  signOut(): void;
  headers(): Record<string, string>;
}

export interface IRemoteSlice {
  path: string;
  heading: string;
  load: (contract: IHostContract) => Promise<unknown>;
}

/** Starts the host. `artifacts` is what the entry chose; a feature or a remote is the slice under test. */
export const startHost = async (opts: {
  artifacts: TArtifactIndexInput;
  features?: Array<TFeature>;
  remote?: IRemoteSlice;
  openPath?: string;
}): Promise<void> => {
  const state = { merchant: 'm-1' };

  class CompareHostApplication extends BaseArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'compare-host', version: '0.0.0', description: 'A host of one slice' };
    }

    override artifacts(): TArtifactIndexInput {
      return opts.artifacts;
    }

    override features() {
      return opts.features ?? [];
    }

    bindContext(): void {
      this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({
        url: '/api',
        noAuth: { paths: ['/auth/sign-in', '/auth/refresh'] },
        authRecovery: { refreshTokenPath: '/auth/refresh' },
      });
      this.bind({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }).toValue({ use: true });
      this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
        i18nSources: { en: englishMessages },
        languages: [{ locale: 'en', name: 'English' }],
      });
      this.component(IPCComponent);
      this.component(ForeignComponent, {
        options: {
          remotes: () => {
            return opts.remote
              ? [
                  {
                    name: 'charge',
                    load: () => {
                      return opts.remote!.load(contract());
                    },
                  },
                ]
              : [];
          },
          fallback: { loading: 'Loading the remote' },
        },
      });
    }
  }

  const application = new CompareHostApplication();
  const contract = (): IHostContract => {
    const authService = application.get<DefaultAuthService>({ key: CoreBindings.DEFAULT_AUTH_SERVICE });
    const authProvider = application.get<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });

    return {
      baseURL: '/api',
      token: () => {
        return authService.getAuth() ?? undefined;
      },
      refresh: () => {
        return authProvider.refreshToken();
      },
      signOut: () => {
        authProvider.logout({});
      },
      headers: () => {
        return { 'x-merchant': state.merchant };
      },
    };
  };

  await application.start();

  const authProvider = application.get<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });

  Reflect.set(window, '__host', {
    hasHostService:
      application.getMetadataRegistry().getBindingKey({ target: HostChargeService }) !== undefined,
    signIn: () => {
      return authProvider.login({ username: 'user', password: 'secret' });
    },
    setMerchant: (merchant: string) => {
      state.merchant = merchant;
    },
  });

  const HostHome = () => {
    return (
      <section data-testid="host-home">
        <h2>Host home</h2>
        <Link to={opts.openPath ?? '/inventory/charge/charges'}>Open</Link>
      </section>
    );
  };

  const root = document.getElementById('root');

  if (!root) {
    throw getError({ message: '[compare] The page has no #root element' });
  }

  const { remote } = opts;

  createRoot(root).render(
    <ApplicationContext.Provider value={{ container: application, logger: null }}>
      <ForeignHostProvider>
        <ArdorApplication
          container={application}
          suspense={<p>Loading</p>}
          resources={[{ name: 'home', list: HostHome }]}
          routes={
            remote
              ? [
                  {
                    path: 'inventory/charge/*',
                    element: <ForeignOutlet remote="charge" basePath="/inventory/charge" />,
                  },
                ]
              : []
          }
        />
      </ForeignHostProvider>
    </ApplicationContext.Provider>,
  );
};

export { DefaultAuthProvider };
