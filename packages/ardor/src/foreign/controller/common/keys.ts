import { IPCServerKeys } from '../../ipc/common/keys.ts';
import { ConstClass } from '@venizia/ignis-helpers/common';

/** The container keys of the IPC component. */
export class IPCBindingKeys extends ConstClass {
  /** The one server of the application: the component reads it when it is bound, else creates and binds it. */
  static readonly SERVER = IPCServerKeys.SERVER;
}

/** The `messageCode` of an error the component raises while it wires the controllers. */
export class IPCControllerErrorCodes extends ConstClass {
  static readonly CONTROLLER_INVALID = 'ipc.controller_invalid';
}
