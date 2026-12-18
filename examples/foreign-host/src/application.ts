import 'reflect-metadata';

import AutoArtifacts from '@venizia/ignis-boot/auto';

import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
  type TArtifactIndexInput,
} from '@venizia/ardor';

import { remotes } from '#src/remotes';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'foreign-host', version: '0.0.0', description: 'ARDOR shell for a foreign app' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: { remotes, fallback: { loading: 'Loading the inventory remote' } },
    });
  }
}
