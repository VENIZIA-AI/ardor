import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';
import { BindingKey, type Container, inject } from '@venizia/ignis-inversion';
import { component } from '@venizia/ignis-kernel/metadata';

import { DiscoveringTestApplication } from './test-application.ts';
import { restoreArtifactsAfterEach } from '#src/__tests__/support/artifact-registry';
import { CoreBindings, type IApplicationInfo } from '#src/common/index';
import { BaseComponent } from '#src/artifact/bases';

interface ILabelOptions {
  label: string;
}

const LABEL_KEY = BindingKey.build<ILabelOptions>({ key: '@test/label/options' });

/** Takes its options from the registration, else from the options key, as IGNIS's own components do. */
class LabelComponent extends BaseComponent<ILabelOptions> {
  label = '';

  constructor(@inject({ key: CoreBindings.APPLICATION_INSTANCE }) private container: Container) {
    super({ scope: LabelComponent.name });
  }

  override binding(): void {
    this.label = (this.options ?? this.container.get({ key: LABEL_KEY })).label;
  }
}

class HookApplication extends DiscoveringTestApplication {
  constructor(private readonly bindIt: (app: HookApplication) => void) {
    super();
  }

  getAppInfo(): IApplicationInfo {
    return { name: 'options', version: '1.0.0', description: 'component options' };
  }

  bindContext(): void {
    this.bindIt(this);
  }
}

const started = async (bindIt: (app: HookApplication) => void) => {
  const application = new HookApplication(bindIt);
  await application.start();

  return application;
};

describe('component options at registration', () => {
  restoreArtifactsAfterEach();

  test('the options passed win over the options key', async () => {
    const application = await started((app) => {
      app.bind({ key: LABEL_KEY }).toValue({ label: 'from the key' });
      app.component(LabelComponent, { options: { label: 'from the registration' } });
    });

    expect(application.get({ target: LabelComponent }).label).toBe('from the registration');
  });

  test('the options key is the fallback when none is passed', async () => {
    const application = await started((app) => {
      app.bind({ key: LABEL_KEY }).toValue({ label: 'from the key' });
      app.component(LabelComponent);
    });

    expect(application.get({ target: LabelComponent }).label).toBe('from the key');
  });

  test('a component registered in bindContext() is configured at start', async () => {
    const application = await started((app) => {
      app.component(LabelComponent, { options: { label: 'configured' } });
    });

    const resolved = application.get({ target: LabelComponent });

    expect(resolved.label).toBe('configured');
    expect(application.get({ target: LabelComponent })).toBe(resolved);
  });

  test('a component found by its stereotype is configured with the key', async () => {
    @component()
    class DiscoveredLabel extends LabelComponent {}

    const application = await started((app) => {
      app.bind({ key: LABEL_KEY }).toValue({ label: 'discovered' });
    });

    expect(DiscoveredLabel.name).toBe('DiscoveredLabel');
    expect(application.get({ target: DiscoveredLabel }).label).toBe('discovered');
  });
});
