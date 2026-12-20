import 'reflect-metadata';

import {
  ArdorApplication,
  BaseArdorApplication,
  CoreBindings,
  englishMessages,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import { ForeignApplication } from '@venizia/ardor/remote';
import { PackageChargeService } from './services/package-service';
import { ArtifactGroup } from '@venizia/ignis-kernel/metadata';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router-dom';

const PackageGroup = ArtifactGroup.define({ folder: 'services' });

class PackageApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'package-charge', version: '0.0.0', description: 'A remote in its own package' };
  }

  override artifacts(): TArtifactIndexInput {
    return [PackageGroup];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
    this.bind({ key: CoreBindings.I18N_PROVIDER_OPTIONS }).toValue({
      i18nSources: { en: englishMessages },
      languages: [{ locale: 'en', name: 'English' }],
    });
  }
}

const PackageList = () => {
  return (
    <section data-testid="package-list">
      <h2>Charges (package remote)</h2>
    </section>
  );
};

export default ForeignApplication.fromArdor({
  name: 'inventory',
  expose: './application',
  createApplication: () => {
    return new PackageApplication();
  },
  render: ({ application, container, basePath }) => {
    let isBound = false;

    try {
      const key = application.getMetadataRegistry().getBindingKey({ target: PackageChargeService });

      isBound = key !== undefined && application.get({ key, isOptional: true }) !== undefined;
    } catch {
      isBound = false;
    }

    Reflect.set(window, '__packageProbe', { isBound });

    const root = createRoot(container);
    const router = createHashRouter(
      [
        {
          path: '*',
          element: (
            <ArdorApplication
              container={application}
              suspense={<p>Loading</p>}
              resources={[{ name: 'charges', list: PackageList }]}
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
