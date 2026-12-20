import 'reflect-metadata';

import './charge/charge.css';

import { LocalChargeMarker } from '#src/charge/charge-marker';
import { LocalHostMarker } from '#src/host/host-marker';
import { isBoundIn, isGroupMode, isOwnRouterMode } from '#src/local-services';
import {
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  englishMessages,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { createRoot } from 'react-dom/client';
import { createHashRouter, Link, RouterProvider } from 'react-router-dom';

const ChargeGroup = ArtifactGroup.define({ folder: 'charge' });

export class ChargeApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'local-charge', version: '0.0.0', description: 'A local-import remote' };
  }

  override artifacts(): TArtifactIndexInput {
    return isGroupMode() ? [ChargeGroup] : [AutoArtifacts];
  }

  bindContext(): void {
    if (!isGroupMode()) {
      return;
    }

    // A group lists no @configuration class, so the options of the providers are bound here.
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
    this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
      i18nSources: { en: englishMessages },
      languages: [{ locale: 'en', name: 'English' }],
    });
  }
}

const ChargeList = () => {
  return (
    <section data-testid="charge-list" className="charge-box">
      <h2>Charges (local remote)</h2>
      <Link to="/charges/1/show">Charge 1</Link>
    </section>
  );
};

const ChargeShow = () => {
  return (
    <section data-testid="charge-show">
      <h2>Charge 1 (local remote)</h2>
      <Link to="/charges">Back to the charges</Link>
    </section>
  );
};

export const probe: { hasHostMarker?: boolean; hasChargeMarker?: boolean; mounts: number } = {
  mounts: 0,
};

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  createApplication: () => {
    return new ChargeApplication();
  },
  render: ({ application, container, basePath }) => {
    probe.mounts += 1;
    probe.hasHostMarker = isBoundIn({ container: application, target: LocalHostMarker });
    probe.hasChargeMarker =
      isBoundIn({ container: application, target: LocalChargeMarker });
    Reflect.set(window, '__chargeProbe', probe);

    const root = createRoot(container);
    const shell = (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        basename={isOwnRouterMode() ? undefined : basePath}
        resources={[{ name: 'charges', list: ChargeList, show: ChargeShow }]}
      />
    );

    if (isOwnRouterMode()) {
      // react-admin makes a hash router when it finds none and never disposes it: this one is disposed on unmount.
      const router = createHashRouter([{ path: '*', element: shell }], { basename: basePath });

      root.render(<RouterProvider router={router} />);

      return () => {
        root.unmount();
        router.dispose();
      };
    }

    root.render(shell);

    return () => {
      root.unmount();
    };
  },
});
