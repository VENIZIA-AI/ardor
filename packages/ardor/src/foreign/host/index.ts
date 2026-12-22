export {
  ForeignChannelHook,
  type IForeignChannelHandle,
  type IForeignCheckLeaveOptions,
} from './channel/index.ts';
export type { IForeignLocation, IForeignNavigate, IForeignOutletProps } from './common/types.ts';
export { ForeignOutlet } from './outlet/outlet.component.tsx';
export type { IForeignLoadContext, IForeignRemote } from '../wire/index.ts';
export {
  ForeignContract,
  ForeignEvents,
  type IIPCCommandDescription,
  type IIPCContractDescription,
  type IIPCEventDescription,
  type IIPCSchema,
  type ILooseIPCContract,
  type IIPCTypedChannel,
  type IIPCScope,
  IPCContract,
  IPCScopeModes,
  type TIPCContract,
  type TIPCJSONSchema,
} from '../ipc/index.ts';
