import 'reflect-metadata';

import { AbstractArdorApplication, type IApplicationInfo, IPCComponent } from '@venizia/ardor';

import { InventoryController } from '#src/controllers/inventory.controller';

export class InventoryApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'inventory', version: '0.0.0', description: 'ARDOR remote for a foreign host' };
  }

  bindContext(): void {
    this.controller(InventoryController);
    this.component(IPCComponent);
  }
}
