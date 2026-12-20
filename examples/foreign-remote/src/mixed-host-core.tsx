import 'reflect-metadata';

import { MixedChargeService } from '#src/mixed/charge/mixed-service';
import { MixedHostService } from '#src/mixed/host/host-service';
import { isBoundIn } from '#src/local-services';
import {
  ApplicationContext,
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  englishMessages,
  ForeignComponent,
  ForeignHostProvider,
  type IApplicationInfo,
  IPCComponent,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';
import { Link } from 'react-router-dom';

const HostHome = () => {
  return (
    <section data-testid="host-home">
      <h2>Host home</h2>
      <Link to="/inventory/mixed/charges">Mixed</Link>
      <Link to="/inventory/package/charges">Package</Link>
    </section>
  );
};

/** Starts the host with the artifacts the entry file chose: `AutoArtifacts` or a folder group. */
export const startHost = async (opts: { artifacts: TArtifactIndexInput }): Promise<void> => {
  class MixedHostApplication extends BaseArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'mixed-host', version: '0.0.0', description: 'A host of two local remotes' };
    }

    override artifacts(): TArtifactIndexInput {
      return opts.artifacts;
    }

    bindContext(): void {
      this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
      this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
        i18nSources: { en: englishMessages },
        languages: [{ locale: 'en', name: 'English' }],
      });
      this.component(IPCComponent);
      this.component(ForeignComponent, {
        options: {
          remotes: () => {
            return [
              { name: 'mixed', load: () => import('#src/mixed-charge') },
              { name: 'package', load: () => import('foreign-package-remote') },
            ];
          },
          fallback: { loading: 'Loading the remote' },
        },
      });
    }
  }

  const application = new MixedHostApplication();

  await application.start();
  Reflect.set(window, '__hostProbe', {
    hasHostService: isBoundIn({ container: application, target: MixedHostService }),
    hasMixedService: isBoundIn({ container: application, target: MixedChargeService }),
  });

  const root = document.getElementById('root');

  if (!root) {
    throw getError({ message: '[mixed] The page has no #root element' });
  }

  createRoot(root).render(
    <ApplicationContext.Provider value={{ container: application, logger: null }}>
      <ForeignHostProvider>
        <ArdorApplication
          container={application}
          suspense={<p>Loading</p>}
          resources={[{ name: 'home', list: HostHome }]}
          routes={[
            {
              path: 'inventory/mixed/*',
              element: <ForeignOutlet remote="mixed" basePath="/inventory/mixed" />,
            },
            {
              path: 'inventory/package/*',
              element: <ForeignOutlet remote="package" basePath="/inventory/package" />,
            },
          ]}
        />
      </ForeignHostProvider>
    </ApplicationContext.Provider>,
  );
};
