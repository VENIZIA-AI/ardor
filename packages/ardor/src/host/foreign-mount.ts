import { HTTP } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import {
  DirectIPCCarrier,
  IPCChannel,
  IPCChannelSides,
  IPCCloseReasons,
  type IPCServer,
} from '../ipc';
import { ForeignErrorCodes, type IForeignProvider } from '../wire';
import type { IForeignRemotesLike } from './foreign-host-types';

const LOG_SCOPE = 'ForeignMount';

/** The name the remote calls the host by on its end of the channel. */
const HOST_NAME = 'host';

/** Options of `ForeignMount.mount`. */
export interface IForeignHostMountOptions {
  remotes: IForeignRemotesLike;
  /** The `name` of a list entry. */
  remote: string;
  /** The module the remote exposes. */
  expose?: string;
  /** The element the remote renders into. */
  container: HTMLElement;
  basePath: string;
  /** Loads the remote again with force, so a redeployed build is read. */
  isFresh?: boolean;
  /** Extra fields for the remote's `render`; the host's own fields beat them. */
  props?: Record<string, unknown>;
  /** The host's channel server; without it the remote gets no channel. */
  ipc?: IPCServer;
}

/** A remote shown in a container. */
export interface IForeignMounted {
  /** Destroys the remote and closes its channel; safe to call twice. */
  destroy(): Promise<void>;
}

/** Mounts a FEDERATION remote into an element, with its channel to the host. */
export class ForeignMount {
  /**
   * Loads the remote, checks its contract version, opens the channel and renders. A version that differs
   * from the list entry's rejects with CONTRACT_MISMATCH (409) before anything renders; a failing
   * `render` closes the channel, destroys what the remote may have drawn, and rejects.
   */
  static async mount(opts: IForeignHostMountOptions): Promise<IForeignMounted> {
    const { remotes, remote, expose, container, basePath, isFresh, props, ipc } = opts;

    const make = await remotes.load({ remote, expose, isFresh });
    const provider = make();
    const entry = await remotes.get({ remote });

    ForeignMount.checkContract({ provider, remote, expected: entry.contractVersion });

    const ends = ForeignMount.open({ remote, server: ipc });

    try {
      await provider.render({
        ...props,
        dom: container,
        basename: basePath,
        moduleName: expose,
        ipc: ends?.child,
      });
    } catch (error) {
      ForeignMount.close({ remote, ends, server: ipc });
      await ForeignMount.discard({ provider, container, expose });

      throw error;
    }

    let task: Promise<void> | undefined;

    return {
      destroy: () => {
        task ??= ForeignMount.teardown({ provider, container, expose, remote, ends, server: ipc });

        return task;
      },
    };
  }

  private static checkContract(opts: {
    provider: IForeignProvider;
    remote: string;
    expected: string | undefined;
  }): void {
    const { provider, remote, expected } = opts;

    if (expected === undefined || provider.contractVersion === expected) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      messageCode: ForeignErrorCodes.CONTRACT_MISMATCH,
      message: `[ForeignMount] "${remote}" was built for contract "${provider.contractVersion ?? 'none'}" but the remote list states "${expected}" | redeploy the remote or fix the list`,
    });
  }

  private static open(opts: {
    remote: string;
    server: IPCServer | undefined;
  }): { parent: IPCChannel; child: IPCChannel } | undefined {
    const { remote, server } = opts;

    if (!server) {
      return undefined;
    }

    const { parent, child } = DirectIPCCarrier.pair();
    const parentEnd = server.connect({ remote, carrier: parent });
    const childEnd = new IPCChannel({
      remote: HOST_NAME,
      side: IPCChannelSides.CHILD,
      carrier: child,
    });

    return { parent: parentEnd, child: childEnd };
  }

  private static close(opts: {
    remote: string;
    ends: { parent: IPCChannel; child: IPCChannel } | undefined;
    server: IPCServer | undefined;
  }): void {
    const { remote, ends, server } = opts;

    if (!ends || !server) {
      return;
    }

    server.disconnect({ remote, channel: ends.parent });
    ends.child.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  private static async discard(opts: {
    provider: IForeignProvider;
    container: HTMLElement;
    expose: string | undefined;
  }): Promise<void> {
    const { provider, container, expose } = opts;

    try {
      await provider.destroy({ dom: container, moduleName: expose });
    } catch (error) {
      LoggerFactory.getLogger([LOG_SCOPE]).warn(
        'Destroy after a failed render failed | Error: %o',
        error,
      );
    }
  }

  private static async teardown(opts: {
    provider: IForeignProvider;
    container: HTMLElement;
    expose: string | undefined;
    remote: string;
    ends: { parent: IPCChannel; child: IPCChannel } | undefined;
    server: IPCServer | undefined;
  }): Promise<void> {
    const { provider, container, expose, remote, ends, server } = opts;

    try {
      await provider.destroy({ dom: container, moduleName: expose });
    } finally {
      ForeignMount.close({ remote, ends, server });
    }
  }
}
