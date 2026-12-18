import 'reflect-metadata';

import { AbstractArdorApplication, type IApplicationInfo } from '@venizia/ardor';

export class InventoryApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'inventory', version: '0.0.0', description: 'ARDOR remote for a foreign host' };
  }

  bindContext(): void {}
}
