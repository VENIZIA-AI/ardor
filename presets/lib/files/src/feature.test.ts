import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';
import {
  BaseArdorApplication,
  Feature,
  CoreBindings,
  type IApplicationInfo,
  type IFeatureBase,
} from '@venizia/ardor';

import { feature } from '#src/feature';

class ProbeApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'probe', version: '0.0.0', description: 'mounts the {{lib}} feature' };
  }

  override features(): Array<IFeatureBase> {
    return [feature];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
  }
}

describe('the {{lib}} feature', () => {
  test('is named {{lib}}', () => {
    expect(feature.name).toBe('{{lib}}');
  });

  test('an application that lists it starts and reads it back from the container', async () => {
    const application = new ProbeApplication();

    await application.start();

    expect(Feature.read({ container: application })).toEqual([feature]);
  });
});
