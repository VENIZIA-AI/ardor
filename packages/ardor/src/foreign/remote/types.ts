import { ConstClass, type TConstValue, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IPCBindingKeys } from '../controller/keys.ts';
import type { IIPCChannel, IIPCServer } from '../ipc/index.ts';
import type { IForeignMountOptions } from '../wire/index.ts';

/** Where a foreign application stands between `mount` and `unmount`. */
export class ForeignStatuses extends ConstClass {
  static readonly IDLE = 'IDLE';
  static readonly MOUNTING = 'MOUNTING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly DETACHING = 'DETACHING';
}

/** One of the foreign application statuses. */
export type TForeignStatus = TConstValue<typeof ForeignStatuses>;

/** What a foreign application is: mounted into a container, unmounted from it. */
export interface IForeignApplication {
  mount(opts: IForeignMountOptions): Promise<void>;
  unmount(): Promise<void>;
}

/** What an `AbstractForeignApplication` needs to find its stylesheets. */
export interface IForeignApplicationOptions {
  /** The federation name of the remote build. */
  name: string;
  /** The expose key of the module that is mounted. */
  expose: string;
}

/** What `doMount` receives: the host's options, with the elements the stylesheets made. */
export interface IForeignDoMountOptions extends IForeignMountOptions {
  /** Where the application renders. */
  mountElement: HTMLElement;
  /** Where its portals render. */
  portalContainer: HTMLElement;
}

/** Options of `ForeignApplication.from`. */
export interface IForeignApplicationFromOptions {
  name: string;
  expose: string;
  /** The version of the contract the remote was built against. */
  contractVersion?: string;
  /** Makes one application; called once for each container the host renders into. */
  create: (opts: IForeignApplicationOptions) => IForeignApplication;
}

/** The part of an ARDOR application a remote needs: the remote entry does not import ARDOR core. */
export interface IForeignArdorApplication {
  start(): Promise<void>;
  stop?(): Promise<void>;
  /** Finds the IPC server of the application; its controllers then serve the channel the host hands over. */
  get?(opts: { key: typeof IPCBindingKeys.SERVER; isOptional: true }): IIPCServer | undefined;
}

/** What `render` of `ForeignApplication.fromArdor` receives. */
export interface IForeignArdorRenderOptions<A extends IForeignArdorApplication> {
  application: A;
  /** The element to render into. */
  container: HTMLElement;
  /** The element portals render into. */
  portalContainer: HTMLElement;
  basePath: string;
  /** The remote's end of the channel to the host; absent when the host opens none. */
  ipc?: IIPCChannel;
  props?: Record<string, unknown>;
}

/** Options of `ForeignApplication.fromArdor`. */
export interface IForeignApplicationFromArdorOptions<A extends IForeignArdorApplication> {
  name: string;
  expose: string;
  /** The version of the contract the remote was built against. */
  contractVersion?: string;
  createApplication: () => A;
  /** Renders and answers the function that removes what it rendered. */
  render: (opts: IForeignArdorRenderOptions<A>) => TValueOrPromise<() => TValueOrPromise<void>>;
}
