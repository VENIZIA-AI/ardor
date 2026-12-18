import type { TValueOrPromise } from '@venizia/ignis-inversion';
import type { IDuration } from '@venizia/ignis-helpers/common';
import type { IIPCCarrier, IIPCChannel } from '../ipc/index.ts';

/** What a Module Federation bridge provider's `render` receives. `dom` and `basename` are the bridge's own names. */
export interface IForeignRenderOptions {
  dom: HTMLElement;
  moduleName?: string;
  basename?: string;
  memoryRoute?: { entryPath: string; initialState?: Record<string, unknown> };
  /** The remote's end of the channel to the host. Absent when the host opens none. */
  ipc?: IIPCChannel;
  /** The raw end of the wire to the host, given instead of `ipc` to a provider that sets `isRelay`. */
  carrier?: IIPCCarrier;
  /** The connect and call timeout the host resolved for this remote, given with `carrier`. */
  timeout?: IDuration;
  [key: string]: unknown;
}

/** What the host passes to `destroy`. */
export interface IForeignDestroyOptions {
  dom: HTMLElement;
  moduleName?: string;
}

/** The wire of the ecosystem: what every remote exposes, built with the bridge or not. */
export interface IForeignProvider {
  /** The version of the contract the remote was built against; the host compares it with the list entry. */
  contractVersion?: string;
  /** Asks the host for the raw carrier in place of a channel: the provider passes the wire on to a frame. */
  isRelay?: boolean;
  render(opts: IForeignRenderOptions): TValueOrPromise<void>;
  destroy(opts: IForeignDestroyOptions): TValueOrPromise<void>;
}

/** What a remote exports: a function that makes the provider. */
export type TForeignProvider = () => IForeignProvider;

/** ARDOR's own names for the same fields. */
export interface IForeignMountOptions {
  container: HTMLElement;
  basePath: string;
  moduleName?: string;
  props?: Record<string, unknown>;
  /** The remote's end of the channel to the host. */
  ipc?: IIPCChannel;
}

/** Reads the wire's `dom` and `basename` as ARDOR's `container` and `basePath`. */
export class ForeignWire {
  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ipc, ...props } = opts;

    return {
      container: dom,
      moduleName,
      ipc,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }
}
