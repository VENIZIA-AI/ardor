export {
  ForeignChannelHook,
  type IForeignChannelHandle,
  type IForeignCheckLeaveOptions,
} from './channel/index.ts';
export { ForeignOutlet } from './outlet/outlet.component.tsx';
export type { IForeignLoadContext, IForeignRemote } from '../wire/index.ts';
export {
  ForeignContract,
  ForeignEvents,
  type IIPCSchema,
  type IIPCTypedChannel,
  IPCContract,
  type TIPCContract,
} from '../ipc/index.ts';
