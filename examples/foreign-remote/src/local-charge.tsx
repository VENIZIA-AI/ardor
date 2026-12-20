import 'reflect-metadata';

import './charge/charge.css';

import { LocalChargeMarker } from '#src/charge/charge-marker';
import { LocalHostMarker } from '#src/host/host-marker';
import { isBoundIn, isGroupMode } from '#src/local-services';
import {
  ArdorApplication,
  BaseArdorApplication,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { createRoot } from 'react-dom/client';
import { Link } from 'react-router-dom';

const ChargeGroup = ArtifactGroup.define({ folder: 'charge' });

export class ChargeApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'local-charge', version: '0.0.0', description: 'A local-import remote' };
  }

  override artifacts(): TArtifactIndexInput {
    return isGroupMode() ? [ChargeGroup] : [AutoArtifacts];
  }

  bindContext(): void {}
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
  name: 'charge',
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

    root.render(
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        basename={basePath}
        resources={[{ name: 'charges', list: ChargeList, show: ChargeShow }]}
      />,
    );

    return () => {
      root.unmount();
    };
  },
});
