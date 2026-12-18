import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import {
  DirectIPCCarrier,
  type IIPCCarrier,
  type IIPCChannel,
  type IIPCServer,
  type IIPCTypedChannel,
  type ILooseIPCContract,
  type IIPCContract,
  IPCChannel,
  IPCCloseReasons,
  type TIPCRateLimit,
} from '../ipc/index.ts';
import { ForeignErrorCodes, ForeignScopes, type IForeignProvider } from '../wire/index.ts';
import type { IForeignRemotesLike } from './types.ts';

interface IForeignMountEnds {
  parent: IIPCChannel;
  /** The remote's end as a channel; absent for a relay provider. */
  child?: IIPCChannel;
  /** The remote's end as a carrier: what a relay provider gets. */
  carrier: IIPCCarrier;
}

/** Options of `ForeignMount.mount`. */
export interface IForeignHostMountOptions {
  remotes: IForeignRemotesLike;
  /** The `name` of a list entry. */
  remote: string;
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

/** Mounts a remote into an element, with its channel to the host. */
export class ForeignMount {
  /**
   * Loads the remote, checks its contract version, opens the channel and renders. A version that differs
   * from the list entry's rejects with CONTRACT_MISMATCH (409) before anything renders; a failing
   * `render` closes the channel, destroys what the remote may have drawn, and rejects.
   */
  static async mount<T extends IIPCContract = ILooseIPCContract>(
    opts: IForeignHostMountOptions,
  ): Promise<IForeignMounted<T>> {
    const { remotes, remote, container, basePath, isFresh, props, ipc } = opts;

    const [make, entry] = await Promise.all([
      remotes.load({ remote, isFresh }),
      remotes.get({ remote }),
    ]);
    const provider = make();

    ForeignMount.checkContract({ provider, remote, expected: entry.contractVersion });

    const ends = ForeignMount.open({
      remote,
      server: ipc,
      timeout: entry.timeout,
      rateLimit: entry.rateLimit,
      isRelay: provider.isRelay === true,
    });

    try {
      await provider.render({
        ...props,
        dom: container,
        basename: basePath,
        ipc: ends?.child,
        ...(provider.isRelay === true && ends
          ? { carrier: ends.carrier, timeout: entry.timeout ?? ipc?.timeout }
          : {}),
      });
    } catch (error) {
      ForeignMount.close({ remote, ends, server: ipc });
      await ForeignMount.discard({ provider, container });

      throw error;
    }

    let task: Promise<void> | undefined;

    return {
      channel: ends?.parent,
      destroy: () => {
        task ??= ForeignMount.teardown({ provider, container, remote, ends, server: ipc });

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
    rateLimit: TIPCRateLimit | undefined;
    isRelay: boolean;
  }): IForeignMountEnds | undefined {
    const { remote, server, timeout, rateLimit, isRelay } = opts;

    if (!server) {
      return undefined;
    }

    const { parent, child } = DirectIPCCarrier.pair();
    const parentEnd = server.connect({ remote, carrier: parent, timeout, rateLimit });

    if (isRelay) {
      return { parent: parentEnd, carrier: child };
    }

    const childEnd = new IPCChannel({
      remote: ForeignScopes.HOST,
      carrier: child,
      timeout: timeout ?? server.timeout,
    });

    return { parent: parentEnd, child: childEnd, carrier: child };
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

    if (ends.child) {
      ends.child.close({ reason: IPCCloseReasons.HOST_CLOSED });
    } else {
      ends.carrier.close();
    }
  }

  private static async discard(opts: {
    provider: IForeignProvider;
    container: HTMLElement;
  }): Promise<void> {
    const { provider, container } = opts;

    try {
      await provider.destroy({ dom: container });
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
    remote: string;
    ends: IForeignMountEnds | undefined;
    server: IIPCServer | undefined;
  }): Promise<void> {
    const { provider, container, remote, ends, server } = opts;

    try {
      await provider.destroy({ dom: container });
    } finally {
      ForeignMount.close({ remote, ends, server });
    }
  }
}
