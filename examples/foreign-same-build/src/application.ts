import 'reflect-metadata';

import { ShellContract } from '#src/contract';
import { remotes } from '#src/remotes';
import { ShellController } from '#src/shell/controller';
import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
  IPCGrantRules,
} from '@venizia/ardor';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return {
      name: 'same-build',
      version: '0.0.0',
      description: 'An ARDOR shell with local modules',
    };
  }

  bindContext(): void {
    // By hand, not AutoArtifacts: one build holds every module's controllers, and each application must register only its own.
    this.controller(ShellController);

    this.component(IPCComponent, {
      options: {
        contract: ShellContract,
        grants: new IPCGrantRules({
          rules: ['inventory', 'billing'].map((from) => {
            return { from, to: 'host', scope: ['shell.navigate'] };
          }),
        }),
      },
    });

    this.component(ForeignComponent, { options: { remotes } });
  }
}
