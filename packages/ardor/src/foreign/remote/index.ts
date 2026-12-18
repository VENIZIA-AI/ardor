export { ForeignApplication } from './application/application.ts';
export {
  ForeignFrame,
  type IForeignFrameConnectOptions,
  type IForeignFrameRouter,
  type IForeignFrameSyncRouteOptions,
} from './frame/frame.ts';
export { type IIPCChannelHandle, IPCChannelHook, IPCChannelProvider } from './react/ipc.hook.ts';
export { ForeignEvents } from '../ipc/common/constants.ts';
export type { TForeignProvider } from '../wire/index.ts';
