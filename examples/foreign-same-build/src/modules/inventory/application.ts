import 'reflect-metadata';

import { InventoryController } from '#src/modules/inventory/controller';
import { AbstractArdorApplication, type IApplicationInfo, IPCComponent } from '@venizia/ardor';

export class InventoryApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'inventory', version: '0.0.0', description: 'The inventory module' };
  }

  bindContext(): void {
    this.controller(InventoryController);
    this.component(IPCComponent);
  }
}
