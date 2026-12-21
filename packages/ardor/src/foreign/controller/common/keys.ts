import { ConstClass } from '@venizia/ignis-helpers/common';
import { BindingKey } from '@venizia/ignis-inversion';
import { IPCServerKeys } from '../../ipc/common/keys.ts';
import type { IIPCGrantProvider } from '../../ipc/grants/grants.ts';

/** The container keys of the IPC component. */
export class IPCBindingKeys extends ConstClass {
  /** The one server of the application: the component reads it when it is bound, else creates and binds it. */
  static readonly SERVER = IPCServerKeys.SERVER;
  /** The grant provider the component builds from a class, so its constructor can `@inject`. */
  static readonly GRANTS = BindingKey.build<IIPCGrantProvider>({ key: '@app/ipc/grants' });
}

/** The `messageCode` of an error the component raises while it wires the controllers. */
export class IPCControllerErrorCodes extends ConstClass {
  static readonly CONTROLLER_INVALID = 'ipc.controller_invalid';
}
