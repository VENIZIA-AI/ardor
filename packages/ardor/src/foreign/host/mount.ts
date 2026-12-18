import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import {
  DirectIPCCarrier,
  type IIPCChannel,
  type IIPCServer,
  type IIPCTypedChannel,
  type ILooseIPCContract,
  type IIPCContract,
  IPCChannel,
  IPCCloseReasons,
} from '../ipc/index.ts';
import {
  ForeignErrorCodes,
  ForeignRemoteTypes,
  ForeignScopes,
  type IForeignProvider,
} from '../wire/index.ts';
import type { IForeignRemotesLike } from './types.ts';

interface IForeignMountEnds {
  parent: IIPCChannel;
  child: IIPCChannel;
}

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
  ipc?: IIPCServer;
}

/** A remote shown in a container. */
export interface IForeignMounted<T extends IIPCContract = ILooseIPCContract> {
  /**
   * The host's end of the channel the server opened for this mount: `channel.invoke({ command, args })` calls a
   * command the remote serves. Closed by `destroy`; absent without `ipc`.
   */
  readonly channel?: IIPCTypedChannel<T>;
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
  static async mount<T extends IIPCContract = ILooseIPCContract>(
    opts: IForeignHostMountOptions,
  ): Promise<IForeignMounted<T>> {
    const { remotes, remote, expose, container, basePath, isFresh, props, ipc } = opts;

    const [make, entry] = await Promise.all([
      remotes.load({ remote, expose, isFresh }),
      remotes.get({ remote }),
    ]);
    const provider = make();

    ForeignMount.checkContract({ provider, remote, expected: entry.contractVersion });

    const timeout = entry.type === ForeignRemoteTypes.FEDERATION ? entry.timeout : undefined;
    const ends = ForeignMount.open({ remote, server: ipc, timeout });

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
      channel: ends?.parent,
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
    server: IIPCServer | undefined;
    timeout: IDuration | undefined;
  }): IForeignMountEnds | undefined {
    const { remote, server, timeout } = opts;

    if (!server) {
      return undefined;
    }

    const { parent, child } = DirectIPCCarrier.pair();
    const parentEnd = server.connect({ remote, carrier: parent, timeout });
    const childEnd = new IPCChannel({
      remote: ForeignScopes.HOST,
      carrier: child,
      timeout: timeout ?? server.timeout,
    });

    return { parent: parentEnd, child: childEnd };
  }

  private static close(opts: {
    remote: string;
    ends: IForeignMountEnds | undefined;
    server: IIPCServer | undefined;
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
      LoggerFactory.getLogger([ForeignScopes.MOUNT]).warn(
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
    ends: IForeignMountEnds | undefined;
    server: IIPCServer | undefined;
  }): Promise<void> {
    const { provider, container, expose, remote, ends, server } = opts;

    try {
      await provider.destroy({ dom: container, moduleName: expose });
    } finally {
      ForeignMount.close({ remote, ends, server });
    }
  }
}
