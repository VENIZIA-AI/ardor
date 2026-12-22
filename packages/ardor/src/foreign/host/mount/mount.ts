import { HTTP } from '@venizia/ignis-helpers/common';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import { IPCChannel } from '../../ipc/channel/channel.ts';
import { IPCCloseReasons } from '../../ipc/common/constants/index.ts';
import type {
  IIPCChannel,
  IIPCTypedChannel,
  ILooseIPCContract,
  TIPCRateLimit,
} from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import { IPCDescription } from '../../ipc/contracts/description.ts';
import type { IIPCServer } from '../../ipc/server/server.ts';
import { DirectIPCTransport } from '../../ipc/transports/direct.transport.ts';
import type { IIPCTransport } from '../../ipc/transports/transport.ts';
import { ForeignErrorCodes, ForeignScopes } from '../../wire/common/constants/index.ts';
import type {
  IForeignNavigation,
  IForeignProvider,
  TForeignHeartbeat,
} from '../../wire/common/types.ts';
import type { IForeignRemotesLike } from '../common/types.ts';

interface IForeignMountEnds {
  parent: IIPCChannel;
  /** The remote's end as a channel; absent for a relay provider. */
  child?: IIPCChannel;
  /** The remote's end as a transport: what a relay provider gets. */
  transport: IIPCTransport;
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
  /** The route of the shell, given to the remote. */
  navigation?: IForeignNavigation;
  /** Aborts when the host no longer wants the mount; the remote's `render` receives it as `signal`. */
  signal?: AbortSignal;
  /** The app's wait for the leave check; the list entry's `leaveTimeout` beats it. */
  leaveTimeout?: IDuration;
  /** The app's heartbeat, given to a relay provider, whose own option beats it. */
  heartbeat?: TForeignHeartbeat;
  /** Called once when a relay provider reports that its remote is lost for good; the channel is closed by then. */
  onLost?: (opts: { error?: unknown }) => void;
}

/** A remote shown in a container. */
export interface IForeignMounted<T extends IIPCContract = ILooseIPCContract> {
  /**
   * The host's end of the channel the server opened for this mount: `channel.invoke({ command, args })` calls a
   * command the remote serves. Closed by `destroy`; absent without `ipc`.
   */
  readonly channel?: IIPCTypedChannel<T>;
  /** The same channel with its whole surface (`emit`, `listen`), for a channel hook; absent without `ipc`. */
  readonly raw?: IIPCChannel;
  /** How long this remote has to answer the leave check: its list entry's, else the app's; absent for the default. */
  readonly leaveTimeout?: IDuration;
  /** Destroys the remote and closes its channel; safe to call twice. */
  destroy(): Promise<void>;
}

/** Mounts a remote into an element, with its channel to the host. */
export class ForeignMount {
  /**
   * Loads the remote, opens the channel, reads the contract the remote states and renders. A contract of the wrong shape
   * or too large rejects with `422 ipc.invalid`, a version that differs from the list entry's with CONTRACT_MISMATCH (409),
   * both before anything renders; a relay provider's page states its contract in its handshake and is refused the same way. A failing
   * `render` closes the channel, destroys what the remote may have drawn, and rejects.
   */
  static async mount<T extends IIPCContract = ILooseIPCContract>(
    opts: IForeignHostMountOptions,
  ): Promise<IForeignMounted<T>> {
    const { remotes, remote, container, basePath, isFresh, props, ipc, signal } = opts;

    const [make, entry] = await Promise.all([
      remotes.load({ remote, isFresh }),
      remotes.get({ remote }),
    ]);
    const provider = make();

    const isRelay = provider.isRelay === true;
    const ends = ForeignMount.open({
      remote,
      server: ipc,
      timeout: entry.timeout,
      rateLimit: entry.rateLimit,
      isRelay,
    });

    try {
      if (!isRelay) {
        ForeignMount.checkContract({
          provider,
          remote,
          expected: entry.contractVersion,
          keep: ends && ipc ? { server: ipc, channel: ends.parent } : undefined,
        });
      }
    } catch (error) {
      ForeignMount.close({ remote, ends, server: ipc });

      throw error;
    }

    try {
      await provider.render({
        ...props,
        dom: container,
        basename: basePath,
        ipc: ends?.child,
        hostNavigation: opts.navigation,
        signal,
        ...(isRelay && ends
          ? {
              transport: ends.transport,
              onContract: ({ contract }: { contract: unknown }) => {
                return ipc?.register({ channel: ends.parent, description: contract });
              },
              rateLimit: entry.rateLimit ?? ipc?.rateLimit,
              heartbeat: opts.heartbeat,
              onDisconnect: ({ reason, error }) => {
                ends.parent.close({ reason });
                ForeignMount.close({ remote, ends, server: ipc });
                opts.onLost?.({ error });
              },
            }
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
      raw: ends?.parent,
      leaveTimeout: entry.leaveTimeout ?? opts.leaveTimeout,
      destroy: () => {
        task ??= ForeignMount.teardown({ provider, container, remote, ends, server: ipc });

        return task;
      },
    };
  }

  /**
   * Reads what a federated remote states: the shape and size (`IPCDescription.parse`), the version against the list
   * entry's, then keeps it in the host's server when there is one. A list entry that expects a version refuses a remote that states none.
   */
  private static checkContract(opts: {
    provider: IForeignProvider;
    remote: string;
    expected: string | undefined;
    keep: { server: IIPCServer; channel: IIPCChannel } | undefined;
  }): void {
    const { provider, remote, expected, keep } = opts;

    const description =
      provider.contract === undefined
        ? undefined
        : keep
          ? keep.server.register({ channel: keep.channel, description: provider.contract })
          : IPCDescription.parse({ value: provider.contract });

    if (expected === undefined || description?.version === expected) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.Conflict,
      messageCode: ForeignErrorCodes.CONTRACT_MISMATCH,
      message: `[ForeignMount] "${remote}" was built for contract "${description?.version ?? 'none'}" but the remote list states "${expected}" | redeploy the remote or fix the list`,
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

    const { parent, child } = DirectIPCTransport.pair();
    const parentEnd = server.connect({
      remote,
      transport: parent,
      timeout,
      rateLimit,
      isFrame: isRelay,
    });

    if (isRelay) {
      return { parent: parentEnd, transport: child };
    }

    const childEnd = new IPCChannel({
      remote: ForeignScopes.HOST,
      name: remote,
      transport: child,
      timeout: timeout ?? server.timeout,
    });

    return { parent: parentEnd, child: childEnd, transport: child };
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
      ends.transport.close();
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
    } finally {
      container.replaceChildren();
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
      // A remote that forgot its cleanup leaves nothing on screen.
      container.replaceChildren();
      ForeignMount.close({ remote, ends, server });
    }
  }
}
