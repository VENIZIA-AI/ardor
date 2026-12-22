import 'reflect-metadata';

import { BillingController } from '#src/modules/billing/controller';
import { AbstractArdorApplication, type IApplicationInfo, IPCComponent } from '@venizia/ardor';

export class BillingApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'billing', version: '0.0.0', description: 'The billing module' };
  }

  bindContext(): void {
    this.controller(BillingController);
    this.component(IPCComponent);
  }
}
