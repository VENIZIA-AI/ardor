import { ConstClass } from '@venizia/ignis-helpers/common';
import { BindingKeys } from '@venizia/ignis-inversion';
import type { IIPCServer } from '../ipc/index.ts';
import type { IIPCComponentOptions } from './component.ts';

/** The container keys of the IPC component. */
export class IPCBindingKeys extends ConstClass {
  /** The one server of the application: the component reads it when it is bound, else creates and binds it. */
  static readonly SERVER = BindingKeys.build<IIPCServer>({ key: '@app/ipc/server' });

  /** The options of the component, read when none were handed over at registration. */
  static readonly OPTIONS = BindingKeys.build<IIPCComponentOptions>({ key: '@app/ipc/options' });
}

/** The `messageCode` of an error the component raises while it wires the controllers. */
export class IPCControllerErrorCodes extends ConstClass {
  static readonly CONTROLLER_INVALID = 'ipc.controller_invalid';
}
