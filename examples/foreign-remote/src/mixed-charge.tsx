import 'reflect-metadata';

import { MixedChargeService } from '#src/mixed/charge/mixed-service';
import { MixedHostService } from '#src/mixed/host/host-service';
import { isBoundIn } from '#src/local-services';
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
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router-dom';

const MixedGroup = ArtifactGroup.define({ folder: 'mixed/charge' });

class MixedChargeApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'mixed-charge', version: '0.0.0', description: 'A remote with its own group' };
  }

  override artifacts(): TArtifactIndexInput {
    return [MixedGroup];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
    this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
      i18nSources: { en: englishMessages },
      languages: [{ locale: 'en', name: 'English' }],
    });
  }
}

const MixedList = () => {
  return (
    <section data-testid="mixed-list">
      <h2>Charges (mixed remote)</h2>
    </section>
  );
};

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  createApplication: () => {
    return new MixedChargeApplication();
  },
  render: ({ application, container, basePath }) => {
    Reflect.set(window, '__mixedProbe', {
      hasHostService: isBoundIn({ container: application, target: MixedHostService }),
      hasMixedService: isBoundIn({ container: application, target: MixedChargeService }),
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
              resources={[{ name: 'charges', list: MixedList }]}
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
