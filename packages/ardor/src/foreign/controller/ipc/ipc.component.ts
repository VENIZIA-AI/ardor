import { CoreBindings } from '@venizia/ardor-kernel';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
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
  /** Whether the server serves `foreign.describe`, see `IIPCServerOptions.describe`. @default { use: true } */
  describe?: IIPCServerOptions['describe'];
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
      describe: this.options?.describe,
    });

    this.application.bind({ key: IPCBindingKeys.SERVER }).toValue(server);

    return server;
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
