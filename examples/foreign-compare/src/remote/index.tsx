import 'reflect-metadata';

import { ChargeRemoteService } from './service';
import {
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  DefaultNetworkRequestService,
  DefaultRestDataProvider,
  type IApplicationInfo,
  type IDataProvider,
  type IAuthTokenRecord,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import { BindingScopes } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router-dom';

/** What the host declares to share with this remote: functions and values, never the host's container. */
export interface IChargeHostContract {
  baseURL: string;
  token(): IAuthTokenRecord | undefined;
  refresh(): Promise<boolean>;
  signOut(): void;
  headers(): Record<string, string>;
}

const ChargeGroup = ArtifactGroup.define({ folder: 'remote' });

const ChargeList = () => {
  return (
    <section data-testid="charge-list">
      <h2>Charges (local remote)</h2>
    </section>
  );
};

export const createProvider = (host: IChargeHostContract) => {
  class ChargeRequestService extends DefaultNetworkRequestService {
    constructor() {
      super({
        name: 'charge-remote',
        baseURL: host.baseURL,
        noAuth: { paths: ['/auth/refresh'] },
        authRecovery: { refreshTokenPath: '/auth/refresh' },
      });
    }

    protected override resolveAuthToken(): IAuthTokenRecord | undefined {
      return host.token();
    }

    protected override async refreshToken(): Promise<boolean> {
      const isRefreshed = await host.refresh();

      // The helper runs onAuthFailure only when refreshToken throws; a refused refresh the host answers with false.
      if (!isRefreshed) {
        throw new Error('[charge] the host could not refresh the session');
      }

      return true;
    }

    protected override onAuthFailure(): Promise<void> {
      host.signOut();

      return Promise.resolve();
    }

    override getRequestProps(opts: Parameters<DefaultNetworkRequestService['getRequestProps']>[0]) {
      this.setHeaders({ headers: host.headers() });

      return super.getRequestProps(opts);
    }
  }

  class ChargeRestDataProvider extends DefaultRestDataProvider {
    protected override createNetworkService(): DefaultNetworkRequestService {
      return new ChargeRequestService();
    }
  }

  class ChargeApplication extends BaseArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'charge-remote', version: '0.0.0', description: 'A remote on a declared contract' };
    }

    override artifacts(): TArtifactIndexInput {
      return [ChargeGroup];
    }

    bindContext(): void {
      this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
        .toProvider(ChargeRestDataProvider)
        .setScope(BindingScopes.SINGLETON);
    }
  }

  return ForeignApplication.fromArdor({
    name: 'inventory',
    expose: './application',
    createApplication: () => {
      return new ChargeApplication();
    },
    render: ({ application, container, basePath }) => {
      const dataProvider = application.get<IDataProvider>({
        key: CoreBindings.DEFAULT_REST_DATA_PROVIDER,
      });
      const registry = application.getMetadataRegistry();

      Reflect.set(window, '__remoteProbe', {
        started: true,
        hasService: registry.getBindingKey({ target: ChargeRemoteService }) !== undefined,
        fetchCharges: () => {
          return dataProvider.getList('charges', { pagination: { page: 1, perPage: 5 } });
        },
      });

      const root = createRoot(container);
      const router = createHashRouter(
        [
          {
            path: '*',
            element: (
              <ArdorApplication
                container={application}
                suspense={<p>Loading</p>}
                resources={[{ name: 'charges', list: ChargeList }]}
              />
            ),
          },
        ],
        { basename: basePath },
      );

      root.render(<RouterProvider router={router} />);

      return () => {
        root.unmount();
        router.dispose();
      };
    },
  });
};
