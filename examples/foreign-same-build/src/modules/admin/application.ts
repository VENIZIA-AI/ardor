import 'reflect-metadata';

import { AbstractArdorApplication, type IApplicationInfo } from '@venizia/ardor';

export class AdminApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'admin', version: '0.0.0', description: 'A react-admin module' };
  }

  bindContext(): void {}
}
