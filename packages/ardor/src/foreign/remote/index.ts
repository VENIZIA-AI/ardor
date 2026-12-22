export { AbstractForeignApplication, ForeignApplication } from './application/application.ts';
export type {
  IForeignApplication,
  IForeignApplicationOptions,
  IForeignDoMountOptions,
} from './common/types.ts';
export {
  ForeignFrame,
  type IForeignFrameConnectOptions,
  type IForeignFrameRouter,
  type IForeignFrameSyncRouteOptions,
} from './frame/frame.ts';
export {
  ForeignNavigation,
  type IForeignNavigationRouter,
  type IForeignNavigationRouterState,
  type IForeignNavigationSyncRouteOptions,
} from './navigation/navigation.ts';
export { ForeignEvents } from '../ipc/common/constants/index.ts';
export { ForeignCommands } from '../wire/common/constants/index.ts';
export {
  ForeignContract,
  type IIPCCommandDescription,
  type IIPCContract,
  type IIPCContractDescription,
  type IIPCEventDescription,
  type IIPCSchema,
  type IIPCScope,
  IPCContract,
  IPCScopeModes,
  type TIPCContract,
  type TIPCJSONSchema,
} from '../ipc/index.ts';
export { IPCChannelHandle, type IIPCChannelHandle } from '../ipc/handle/index.ts';
export type { TForeignTunnelServe } from './common/types.ts';
export type { IForeignNavigation, TForeignProvider } from '../wire/index.ts';
