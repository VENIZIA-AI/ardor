import { useMemo, useState } from 'react';

import type { IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import type { IIPCChannelHandleOptions } from '../../ipc/handle/channel.handle.ts';
import {
  type IIPCChannel,
  type IIPCChannelHandle,
  IPCChannelHandle,
  IPCChannelStatuses,
} from '../../ipc/index.ts';
import { ForeignScopes } from '../../wire/common/constants/index.ts';
import type { IForeignLeaveAnswer } from '../../wire/common/types.ts';
import { checkLeave } from './leave.ts';

/** Options of `checkLeave` on a host handle. */
export interface IForeignCheckLeaveOptions {
  /** How long the remote has to answer; else the remote entry's, else the app's, else 3 s. */
  timeout?: IDuration;
  signal?: AbortSignal;
}

/**
 * The host's channel to one remote, typed by two contracts: `source` is the host's own, whose events it emits;
 * `target` is the remote's, whose commands it calls and whose events it listens to. Before the remote mounts
 * and after it unmounts `invoke` rejects with `503 ipc.channel_closed`, `emit` drops the event and `listen`
 * does nothing; a handler registered in an effect is registered again when the channel arrives, because the
 * hook then answers a new handle.
 */
export interface IForeignChannelHandle<
  S extends IIPCContract,
  T extends IIPCContract,
> extends IIPCChannelHandle<S, T> {
  /**
   * Asks the remote whether the user may leave. Only `{ isAllowed: false }` blocks; no channel, a timeout, an
   * unserved command or any other failure lets the user leave. A router guard calls it.
   */
  checkLeave(opts?: IForeignCheckLeaveOptions): Promise<IForeignLeaveAnswer>;
}

class ForeignChannelHandle<S extends IIPCContract, T extends IIPCContract>
  extends IPCChannelHandle<S, T>
  implements IForeignChannelHandle<S, T>
{
  constructor(opts: IIPCChannelHandleOptions & { link: IChannelLink }) {
    super(opts);
    this.link = opts.link;
  }

  private readonly link: IChannelLink;

  checkLeave(opts?: IForeignCheckLeaveOptions): Promise<IForeignLeaveAnswer> {
    return checkLeave({
      channel: this.channel,
      timeout: opts?.timeout ?? this.link.leaveTimeout,
      signal: opts?.signal,
    });
  }
}

/** What an outlet needs to put its channel into the hook that made the handle. */
export interface IChannelLink {
  set(update: (current: IIPCChannel | undefined) => IIPCChannel | undefined): void;
  owner: IIPCChannel | undefined;
  /** The leave check's wait of the remote the outlet mounted: its entry's, else the app's. */
  leaveTimeout?: IDuration;
}

const links = new WeakMap<object, IChannelLink>();

/** The link between `ForeignOutlet` and the handle of a `ForeignChannelHook`; not a public entry. */
export class ForeignChannelLinks {
  static of(opts: { handle: object | undefined }): IChannelLink | undefined {
    return opts.handle ? links.get(opts.handle) : undefined;
  }

  static attach(opts: {
    link: IChannelLink;
    channel: IIPCChannel;
    leaveTimeout?: IDuration;
  }): void {
    const target = opts.link;
    const { channel } = opts;

    const { owner } = target;

    if (owner && owner !== channel && owner.status === IPCChannelStatuses.CONNECTED) {
      LoggerFactory.getLogger([ForeignScopes.OUTLET]).warn(
        'A channel handle is given to two outlets | Remote: %s and %s | give each outlet its own hook',
        owner.remote,
        channel.remote,
      );

      return;
    }

    target.owner = channel;
    target.leaveTimeout = opts.leaveTimeout;
    target.set(() => {
      return channel;
    });
  }

  static detach(opts: { link: IChannelLink; channel: IIPCChannel }): void {
    const target = opts.link;
    const { channel } = opts;

    if (target.owner === channel) {
      target.owner = undefined;
      target.leaveTimeout = undefined;
    }

    target.set((current) => {
      return current === channel ? undefined : current;
    });
  }
}

/** Makes the React hook of the host's channel to one remote. */
export class ForeignChannelHook {
  /**
   * `useShellToInventoryChannel = ForeignChannelHook.create<{ source: ShellContract; target: InventoryContract }>()`.
   * Pass the handle the hook answers to `ForeignOutlet` as `channel`: the outlet puts the channel into it when
   * the remote mounts and takes it out when it unmounts. One handle serves one outlet.
   */
  static create<
    P extends { source: IIPCContract; target: IIPCContract },
  >(): () => IForeignChannelHandle<P['source'], P['target']> {
    const useChannel = (): IForeignChannelHandle<P['source'], P['target']> => {
      const [channel, setChannel] = useState<IIPCChannel>();
      const [link] = useState((): IChannelLink => {
        return { set: setChannel, owner: undefined };
      });

      return useMemo((): IForeignChannelHandle<P['source'], P['target']> => {
        const handle = new ForeignChannelHandle<P['source'], P['target']>({
          channel,
          link,
          closedMessage:
            '[ForeignChannelHandle] no remote is mounted on this handle | the outlet is not shown yet or was hidden, or IPCComponent is not registered',
        });

        links.set(handle, link);

        return handle;
      }, [channel, link]);
    };

    return useChannel;
  }
}
