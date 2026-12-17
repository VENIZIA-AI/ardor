import { ConstClass, type TConstValue, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BindingKeys } from '@venizia/ignis-inversion';
import type { IPCChannel } from '../ipc';
import type { IForeignMountOptions } from '../wire';

/** Where a foreign application stands between `mount` and `unmount`. */
export class ForeignStatuses extends ConstClass {
  static readonly IDLE = 'IDLE';
  static readonly MOUNTING = 'MOUNTING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly DETACHING = 'DETACHING';
}

/** One of the foreign application statuses. */
export type TForeignStatus = TConstValue<typeof ForeignStatuses>;

/** The binding keys a remote application uses for what the host's container gives it. */
export class ForeignBindings extends ConstClass {
  /** The element portals render into. */
  static readonly PORTAL_CONTAINER = BindingKeys.build<HTMLElement>({
    namespace: '@app/foreign',
    key: 'portal-container',
  });

  /** The path the host mounted the remote under. */
  static readonly BASE_PATH = BindingKeys.build<string>({
    namespace: '@app/foreign',
    key: 'base-path',
  });
}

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

/** Options of `ForeignApplications.from`. */
export interface IForeignApplicationsFromOptions {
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
}

/** What `render` of `ForeignApplications.fromArdor` receives. */
export interface IForeignArdorRenderOptions<A extends IForeignArdorApplication> {
  application: A;
  /** The element to render into. */
  container: HTMLElement;
  /** The element portals render into. */
  portalContainer: HTMLElement;
  basePath: string;
  /** The remote's end of the channel to the host; absent when the host opens none. */
  ipc?: IPCChannel;
  props?: Record<string, unknown>;
}

/** Options of `ForeignApplications.fromArdor`. */
export interface IForeignApplicationsFromArdorOptions<A extends IForeignArdorApplication> {
  name: string;
  expose: string;
  /** The version of the contract the remote was built against. */
  contractVersion?: string;
  createApplication: () => A;
  /** Renders and answers the function that removes what it rendered. */
  render: (opts: IForeignArdorRenderOptions<A>) => TValueOrPromise<() => TValueOrPromise<void>>;
}
