export {
  ForeignChannelHook,
  type IForeignChannelHandle,
  type IForeignCheckLeaveOptions,
} from './channel/index.ts';
export type { IForeignOutletProps } from './common/types.ts';
export { ForeignOutlet } from './outlet/outlet.component.tsx';
export type { IForeignLoadContext, IForeignRemote } from '../wire/index.ts';
export {
  ForeignContract,
  ForeignEvents,
  type IIPCSchema,
  type ILooseIPCContract,
  type IIPCTypedChannel,
  IPCContract,
  type TIPCContract,
} from '../ipc/index.ts';
