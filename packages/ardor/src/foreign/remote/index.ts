export { ForeignApplication } from './application.ts';
export {
  ForeignFrame,
  type IForeignFrameConnectOptions,
  type IForeignFrameRouter,
  type IForeignFrameSyncRouteOptions,
} from './frame.ts';
export { type IIPCChannelHandle, IPCChannelHook, IPCChannelProvider } from './ipc-hooks.ts';
export { ForeignEvents } from '../ipc/foreign-events.ts';
export type { TForeignProvider } from '../wire/index.ts';
