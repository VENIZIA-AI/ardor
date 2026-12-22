import 'reflect-metadata';

import { BaseArdorApplication, CoreBindings, type IApplicationInfo } from '@venizia/ardor';

export class AdminApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'admin', version: '0.0.0', description: 'A react-admin module' };
  }

  bindContext(): void {
    // Never called: the module passes a data provider in memory, and the application refuses to start without a url.
    this.bind({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }).toValue({ url: '/api' });
  }
}
