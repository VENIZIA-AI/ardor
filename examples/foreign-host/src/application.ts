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
import { IPCTunnels } from '@venizia/ardor/tunnel';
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
        // Framed pages may open and take tunnels: the e2e opens one from the framed notes to a federated and to a framed remote.
        tunnel: IPCTunnels.with({ canFrameTunnel: true }),
        grants: new IPCGrantRules({
          rules: [
            ...['inventory', 'notes', 'stock', 'tally', 'counter', 'ledger', 'console'].map(
              (from) => {
                return { from, to: 'host', scope: ['shell.token'] };
              },
            ),
            { from: 'notes', to: 'inventory', scope: ['inventory.read'] },
            { from: 'notes', to: 'ledger', scope: ['inventory.read'] },
          ],
        }),
      },
    });

    this.component(ForeignComponent, {
      options: { remotes, fallback: { loading: 'Loading the inventory remote' } },
    });
  }
}
