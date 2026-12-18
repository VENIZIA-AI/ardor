import 'reflect-metadata';

import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
} from '@venizia/ardor';

import { ShellController } from '#src/controllers/shell.controller';
import { remotes } from '#src/remotes';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'foreign-host', version: '0.0.0', description: 'ARDOR shell for a foreign app' };
  }

  bindContext(): void {
    this.controller(ShellController);
    this.component(IPCComponent);
    this.component(ForeignComponent, {
      options: { remotes, fallback: { loading: 'Loading the inventory remote' } },
    });
  }
}
