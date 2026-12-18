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
export { ForeignEvents } from '../ipc/common/constants/index.ts';
export type { TForeignProvider } from '../wire/index.ts';
