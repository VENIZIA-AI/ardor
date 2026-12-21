import { CoreBindings } from '@venizia/ardor-kernel';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { BindingScopes, getError } from '@venizia/ignis-inversion';
import type { Binding } from '@venizia/ignis-inversion';
import type { ArtifactApplication } from '@venizia/ignis-kernel/application';
import { BaseComponent } from '@venizia/ignis-kernel/component';
import {
  BindingNamespaces,
  ControllerTransports,
  inject,
  MetadataRegistry,
} from '@venizia/ignis-kernel/metadata';
import type { TIPCErrorHandler, TIPCRateLimit } from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import type { BaseIPCGrantProvider, IIPCGrantProvider } from '../../ipc/grants/grants.ts';
import { IPCServer } from '../../ipc/server/server.ts';
import type { IIPCServer, IIPCServerOptions } from '../../ipc/server/server.ts';
import { IPCBindingKeys, IPCControllerErrorCodes } from '../common/keys.ts';
import { BaseIPCController } from '../controllers/base.controller.ts';

/** Options of `IPCComponent`. */
export interface IIPCComponentOptions {
  /** The default `invoke` timeout of every channel of the server. */
  timeout?: IDuration;
  /** The limit of every channel of the server: 100 calls and events in each second when absent. */
  rateLimit?: TIPCRateLimit;
  /** Handed to the server and every channel: hears the errors no caller sees (see `TIPCErrorHandler`). */
  onError?: TIPCErrorHandler;
  /** The shell's contract: `IPCServer.describe()` answers it and `foreign.describe` serves it to a remote. */
  contract?: IIPCContract;
  /**
   * Decides what a remote holds at the shell: an `IPCGrantRules`, any provider instance, or a `BaseIPCGrantProvider`
   * class the container builds (once) so it can `@inject`. Without it no command with a `scope` is served.
   */
  grants?: IIPCGrantProvider | (new (...args: never[]) => BaseIPCGrantProvider);
  /** Whether the server serves `foreign.describe`, see `IIPCServerOptions.describe`. @default { use: true } */
  describe?: IIPCServerOptions['describe'];
  /** `IPCTunnels.with()` lets remotes ask for a tunnel to each other, see `IIPCServerOptions.tunnel` */
  tunnel?: IIPCServerOptions['tunnel'];
}

/**
 * Serves every controller whose `@controller` metadata names the IPC transport: one `IPCServer` (the one bound
 * under `IPCBindingKeys.SERVER`, else a new one, bound there) takes each controller as a source. Controllers of
 * any other transport are left alone.
 */
export class IPCComponent extends BaseComponent<IIPCComponentOptions> {
  private readonly application: ArtifactApplication;

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) application: ArtifactApplication,
  ) {
    super({ scope: IPCComponent.name });
    this.application = application;
  }

  override async binding(): Promise<void> {
    const server = this.resolveServer();

    await this.application.drainByTag<unknown>({
      tag: BindingNamespaces.CONTROLLER,
      configured: new Set<string>(),
      onEach: ({ binding }) => {
        this.attach({ binding, server });

        return Promise.resolve();
      },
    });
  }

  private resolveServer(): IIPCServer {
    const bound = this.application.get({ key: IPCBindingKeys.SERVER, isOptional: true });

    if (bound) {
      return bound;
    }

    const server = new IPCServer({
      timeout: this.options?.timeout,
      rateLimit: this.options?.rateLimit,
      onError: this.options?.onError,
      contract: this.options?.contract,
      grants: this.resolveGrants(),
      describe: this.options?.describe,
      tunnel: this.options?.tunnel,
    });

    this.application.bind({ key: IPCBindingKeys.SERVER }).toValue(server);

    return server;
  }

  private resolveGrants(): IIPCGrantProvider | undefined {
    const grants = this.options?.grants;

    if (typeof grants !== 'function') {
      return grants;
    }

    this.application
      .bind({ key: IPCBindingKeys.GRANTS })
      .toClass(grants)
      .setScope(BindingScopes.SINGLETON);

    return this.application.get({ key: IPCBindingKeys.GRANTS, isOptional: false });
  }

  private attach(opts: { binding: Binding<unknown>; server: IIPCServer }): void {
    const { binding, server } = opts;
    const target = binding.boundClass();

    if (!target) {
      return;
    }

    const metadata = MetadataRegistry.getInstance().controllers.metadata({ target });

    if (metadata?.transport !== ControllerTransports.IPC) {
      return;
    }

    const instance = this.application.get({ key: binding.key, isOptional: false });

    if (!(instance instanceof BaseIPCController)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: IPCControllerErrorCodes.CONTROLLER_INVALID,
        message: `[IPCComponent] '${String(binding.key)}' names the IPC transport but does not extend BaseIPCController | extend BaseIPCController`,
      });
    }

    instance.binding();
    server.addSource({ source: instance });
  }
}
