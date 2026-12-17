import { ConstClass } from '@venizia/ignis-helpers/common';
import { BindingKeys } from '@venizia/ignis-inversion';
import type { ArtifactApplication } from '@venizia/ignis-kernel/application';
import type { IPCServer } from './ipc-server';
import type { IIPCComponentOptions } from './ipc-component';

/** The container keys of the IPC component. */
export class IPCBindingKeys extends ConstClass {
  /**
   * The key ARDOR's application binds itself under; the component reads the controllers from it. The string
   * must equal `CoreBindings.APPLICATION_INSTANCE` of `@venizia/ardor-kernel`.
   */
  static readonly APPLICATION_INSTANCE = BindingKeys.build<ArtifactApplication>({
    key: '@app/application/instance',
  });

  /** The one server of the application: the component reads it when it is bound, else creates and binds it. */
  static readonly SERVER = BindingKeys.build<IPCServer>({ key: '@app/ipc/server' });

  /** The options of the component, read when none were handed over at registration. */
  static readonly OPTIONS = BindingKeys.build<IIPCComponentOptions>({ key: '@app/ipc/options' });
}

/** The `messageCode` of an error the IPC controllers and the component raise while they wire handlers. */
export class IPCControllerErrorCodes extends ConstClass {
  static readonly COMMAND_DUPLICATE = 'ipc.command_duplicate';
  static readonly CONTROLLER_INVALID = 'ipc.controller_invalid';
}
