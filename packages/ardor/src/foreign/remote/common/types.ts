import type { TConstValue, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IPCServerKeys } from '../../ipc/common/keys.ts';
import type { IIPCChannel } from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import type { IIPCServer } from '../../ipc/server/server.ts';
import type { IForeignMountOptions, IForeignNavigation } from '../../wire/common/types.ts';
import type { IForeignTunnelOpened } from '../tunnel/tunnel.ts';
import type { ForeignStatuses } from './constants/index.ts';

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

/**
 * What a remote takes tunnels with: `ForeignTunnel.serve()` from `@venizia/ardor/remote/tunnel`. A remote that is not
 * given one takes none, and does not carry the code.
 */
export type TForeignTunnelServe = (opts: {
  channel: IIPCChannel;
  contract: IIPCContract;
  onOpen?: (opts: IForeignTunnelOpened) => void;
}) => () => void;

/** Options of `ForeignApplication.from`. */
export interface IForeignApplicationFromOptions {
  name: string;
  expose: string;
  /** The contract the remote exposes: its `version` is the contract version the host compares with its list entry, and the host keeps its description before it renders. */
  contract?: IIPCContract;
  /** Answers whether the user may leave the remote; the host asks before it navigates away. Without it the user may always leave. */
  canLeave?: () => TValueOrPromise<boolean>;
  /** Makes one application; called once for each container the host renders into. */
  create: (opts: IForeignApplicationOptions) => IForeignApplication;
  /** Takes tunnels from other remotes: `ForeignTunnel.serve({ accept, onOpen })`; `onOpen` serves each tunnel with `channel.handle`. Needs a `contract`. */
  tunnel?: TForeignTunnelServe;
}

/** The part of an ARDOR application a remote needs: the remote entry does not import ARDOR core. */
export interface IForeignArdorApplication {
  start(): Promise<void>;
  stop?(): Promise<void>;
  /** Finds the IPC server of the application; its controllers then serve the channel the host hands over. */
  get?(opts: { key: typeof IPCServerKeys.SERVER; isOptional: true }): IIPCServer | undefined;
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
  /** The route of the shell, for `ForeignNavigation.syncRoute`; absent when the outlet has no `location` and `navigate`. */
  navigation?: IForeignNavigation;
  props?: Record<string, unknown>;
}

/** Options of `ForeignApplication.fromArdor`. */
export interface IForeignApplicationFromArdorOptions<A extends IForeignArdorApplication> {
  name: string;
  expose: string;
  /** The contract the remote exposes: its `version` is the contract version the host compares with its list entry, and the host keeps its description before it renders. */
  contract?: IIPCContract;
  /** Answers whether the user may leave the remote; the host asks before it navigates away. Without it the user may always leave. */
  canLeave?: () => TValueOrPromise<boolean>;
  createApplication: () => A;
  /** Takes tunnels from other remotes: `ForeignTunnel.serve({ accept })`; the commands of the application's IPC controllers serve them. Needs a `contract`. */
  tunnel?: TForeignTunnelServe;
  /** Renders and answers the function that removes what it rendered. */
  render: (opts: IForeignArdorRenderOptions<A>) => TValueOrPromise<() => TValueOrPromise<void>>;
}
