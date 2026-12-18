import type { IIPCServer } from '../server/server.ts';
import { ConstClass } from '@venizia/ignis-helpers/common';
import { BindingKey } from '@venizia/ignis-inversion';

/** The container key of the one IPC server of an application, shared by the host controllers and the remote entry. */
export class IPCServerKeys extends ConstClass {
  static readonly SERVER = BindingKey.build<IIPCServer>({ key: '@app/ipc/server' });
}
