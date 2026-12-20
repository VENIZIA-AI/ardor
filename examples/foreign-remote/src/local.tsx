import 'reflect-metadata';

import { LocalChargeMarker } from '#src/charge/charge-marker';
import { LocalHostMarker } from '#src/host/host-marker';
import { isBoundIn, isGroupMode } from '#src/local-services';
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
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';
import { Link } from 'react-router-dom';

const HostGroup = ArtifactGroup.define({ folder: 'host' });

class HostApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'local-host', version: '0.0.0', description: 'A host of a local-import remote' };
  }

  override artifacts(): TArtifactIndexInput {
    return isGroupMode() ? [HostGroup] : [AutoArtifacts];
  }

  bindContext(): void {
    if (isGroupMode()) {
      // A group lists no @configuration class, so the options of the providers are bound here.
      this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
      this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
        i18nSources: { en: englishMessages },
        languages: [{ locale: 'en', name: 'English' }],
      });
    }

    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: {
        remotes: () => {
          return [{ name: 'charge', load: () => import('#src/local-charge') }];
        },
        fallback: { loading: 'Loading the charge remote' },
      },
    });
  }
}

const HostHome = () => {
  return (
    <section data-testid="host-home">
      <h2>Host home</h2>
      <Link to="/inventory/charge/charges">Charges</Link>
      <Link to="/plain">Plain</Link>
    </section>
  );
};

const PlainPage = () => {
  return (
    <section data-testid="plain" className="charge-box">
      <h2>Charges (plain route)</h2>
    </section>
  );
};

const ChargePage = () => {
  return <ForeignOutlet remote="charge" basePath="/inventory/charge" />;
};

const application = new HostApplication();

await application.start();

Reflect.set(window, '__hostProbe', {
  hasHostMarker: isBoundIn({ container: application, target: LocalHostMarker }),
  hasChargeMarker: isBoundIn({ container: application, target: LocalChargeMarker }),
});

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[local] The page has no #root element' });
}

createRoot(root).render(
  <ApplicationContext.Provider value={{ container: application, logger: null }}>
    <ForeignHostProvider>
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        resources={[{ name: 'home', list: HostHome }]}
        routes={[
          { path: 'inventory/charge/*', element: <ChargePage /> },
          { path: 'plain', element: <PlainPage /> },
        ]}
      />
    </ForeignHostProvider>
  </ApplicationContext.Provider>,
);
