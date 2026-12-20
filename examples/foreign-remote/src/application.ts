import 'reflect-metadata';

import {
  AbstractArdorApplication,
  type IApplicationInfo,
  IPCComponent,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export class InventoryApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'inventory', version: '0.0.0', description: 'ARDOR remote for a foreign host' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.component(IPCComponent);
  }
}
