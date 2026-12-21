import 'reflect-metadata';

import { remotes } from '#src/remotes';
import {
  AbstractArdorApplication,
  ForeignComponent,
  type IApplicationInfo,
  IPCComponent,
  IPCGrantRules,
  type TArtifactIndexInput,
} from '@venizia/ardor';
import AutoArtifacts from '@venizia/ignis-boot/auto';

export class Application extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'foreign-host', version: '0.0.0', description: 'ARDOR shell for a foreign app' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.component(IPCComponent, {
      options: {
        grants: new IPCGrantRules({
          rules: ['inventory', 'notes', 'stock', 'tally', 'counter', 'ledger', 'console'].map(
            (from) => {
              return { from, to: 'host', scope: ['shell.token'] };
            },
          ),
        }),
      },
    });

    this.component(ForeignComponent, {
      options: { remotes, fallback: { loading: 'Loading the inventory remote' } },
    });
  }
}
