import { DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import { UUIDV4Generator } from '@venizia/ignis-helpers/uuid';
import { ForeignScopes } from '../../wire/common/constants/index.ts';
import { ForeignDurations } from '../../wire/durations.ts';
import { IPCTransfer } from '../channel/transfer.ts';
import { IPCChannelStatuses, IPCErrorCodes } from '../common/constants/index.ts';
import { IPCTunnelNames } from '../common/constants/ipc-tunnel-names.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type { IIPCChannel, TIPCErrorHandler } from '../common/types.ts';
import type { IIPCContractDescription } from '../contracts/contract.ts';
import type { IIPCGrantProvider } from '../grants/grants.ts';

/** What the shell hands the caller of a tunnel: the ticket, its name, the granted scopes and its end of the `MessageChannel`. */
export interface IIPCTunnelAnswer {
  ticket: string;
  from: string;
  scope: string[];
  /** How long the callee keeps the ticket, in milliseconds. */
  timeout: IDuration;
  port: MessagePort;
}

/** What the server hands the tunnels it makes: where the shell finds what it needs to allocate one. */
export interface IIPCTunnelsContext {
  grants?: IIPCGrantProvider;
  /** The open channels of a remote. */
  find: (opts: { remote: string }) => IIPCChannel[];
  /** The contract a remote stated, kept by its channel. */
  describe: (opts: { channel: IIPCChannel }) => IIPCContractDescription | undefined;
  /** A framed page is not given tunnels yet. */
  isFrame: (opts: { channel: IIPCChannel }) => boolean;
  onError?: TIPCErrorHandler;
}

/** What `IPCServer` asks of its tunnels. */
export interface IIPCTunnels {
  /** Serves `foreign.tunnel` on the channel of a remote. */
  attach(opts: { channel: IIPCChannel }): void;
  forget(opts: { channel: IIPCChannel }): void;
}

/** What `IPCTunnels.with` answers and the server option `tunnel` takes: the server calls it once. */
export type TIPCTunnelsFactory = (opts: IIPCTunnelsContext) => IIPCTunnels;

/**
 * The tunnels the shell allocated: which two channels each one joins, and nothing else. The shell holds no port: it
 * keeps the list only to tell the side that stays when the other unmounts.
 */
export class IPCTunnels implements IIPCTunnels {
  private readonly joined = new Map<string, [IIPCChannel, IIPCChannel]>();
  private readonly timeout: IDuration;
  private readonly opts: IIPCTunnelsContext;

  private readonly canFrameTunnel: boolean;

  private constructor(
    opts: IIPCTunnelsContext & { ticketTimeout: IDuration; canFrameTunnel: boolean },
  ) {
    this.opts = opts;
    this.timeout = opts.ticketTimeout;
    this.canFrameTunnel = opts.canFrameTunnel;
  }

  /**
   * Turns tunnels on for a server: `new IPCServer({ tunnel: IPCTunnels.with() })`. `ticketTimeout` is how long a callee
   * waits for the caller's first message (10 s when absent). Imported from `@venizia/ardor/tunnel`, so a shell that
   * opens none does not carry the code. A framed page may open or take a tunnel only with `canFrameTunnel: true`
   * (off by default: a frame is refused first, so it cannot probe which remotes are mounted).
   */
  static with(
    opts: { ticketTimeout?: IDuration; canFrameTunnel?: boolean } = {},
  ): TIPCTunnelsFactory {
    const ticketTimeout = opts.ticketTimeout ?? { value: 10, unit: DurationUnits.SECOND };

    ForeignDurations.check({ name: 'IPCTunnels', option: 'ticketTimeout', value: ticketTimeout });

    return (context) => {
      return new IPCTunnels({
        ...context,
        ticketTimeout,
        canFrameTunnel: opts.canFrameTunnel === true,
      });
    };
  }

  attach(opts: { channel: IIPCChannel }): void {
    const { channel } = opts;

    channel.handle({
      command: IPCTunnelNames.TUNNEL,
      handler: ({ req }) => {
        return this.open({ caller: channel, to: Reflect.get(Object(req.valid('args')), 'to') });
      },
    });
  }

  /**
   * Answers the caller its end of a new tunnel to `to`, after the callee took the other end. Throws `403` for a frame, for
   * no grant the callee's contract uses, or when the callee refuses; `404` for a remote that is not mounted or states no
   * contract; `409` for one mounted twice; `422` for a name that is not a remote.
   */
  private async open(opts: { caller: IIPCChannel; to: unknown }): Promise<IPCTransfer> {
    const { caller, to } = opts;
    const from = caller.remote;

    if (!this.canFrameTunnel && this.opts.isFrame({ channel: caller })) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
    }

    if (typeof to !== 'string' || to === from || to === ForeignScopes.HOST) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.INVALID });
    }

    const targets = this.opts.find({ remote: to });

    if (targets.length > 1) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.TUNNEL_AMBIGUOUS });
    }

    const [target] = targets;
    const described = target && this.opts.describe({ channel: target });

    if (!target || !described) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.TUNNEL_NOT_FOUND });
    }

    if (!this.canFrameTunnel && this.opts.isFrame({ channel: target })) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
    }

    const used = new Set(
      described.commands.flatMap((command) => {
        return command.scope?.values ?? [];
      }),
    );
    const held = await this.opts.grants?.resolve({ from, to });

    IPCTunnels.assertOpen({ ends: [caller, target] });

    const scope = [...new Set(held)].filter((value) => {
      return used.has(value);
    });

    if (scope.length === 0) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
    }

    const ticket = UUIDV4Generator.generate();
    const { port1, port2 } = new MessageChannel();

    try {
      await target.invoke({
        command: IPCTunnelNames.OFFER,
        args: { from, to, scope, ticket, port: port2, timeout: this.timeout },
        transfer: [port2],
      });
    } catch (error) {
      port1.close();
      port2.close();

      throw Reflect.get(Object(Reflect.get(Object(error), 'normalized')), 'code') ===
        IPCErrorCodes.COMMAND_UNKNOWN
        ? IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN })
        : error;
    }

    if (IPCTunnels.isOpen({ ends: [caller, target] }) === false) {
      port1.close();
      port2.close();
      this.tell({ channel: target, ticket });

      throw IPCErrorFactory.create({ code: IPCErrorCodes.CHANNEL_CLOSED });
    }

    this.joined.set(ticket, [caller, target]);

    return new IPCTransfer({
      result: { ticket, from, scope, timeout: this.timeout, port: port1 },
      transfer: [port1],
    });
  }

  private static isOpen(opts: { ends: IIPCChannel[] }): boolean {
    return opts.ends.every((end) => {
      return end.status !== IPCChannelStatuses.CLOSED;
    });
  }

  /** Throws `503 ipc.channel_closed` when a side closed while the shell waited. */
  private static assertOpen(opts: { ends: IIPCChannel[] }): void {
    if (!IPCTunnels.isOpen(opts)) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.CHANNEL_CLOSED });
    }
  }

  /** Tells the side that stays that its tunnel is gone; a closed side is not told. */
  private tell(opts: { channel: IIPCChannel; ticket: string }): void {
    const { channel, ticket } = opts;

    if (channel.status === IPCChannelStatuses.CLOSED) {
      return;
    }

    channel.invoke({ command: IPCTunnelNames.CLOSE, args: { ticket } }).catch((error: unknown) => {
      this.opts.onError?.({ remote: channel.remote, error, command: IPCTunnelNames.CLOSE });
    });
  }

  /** The channel closed: tells the other side of each of its tunnels, and forgets them. */
  forget(opts: { channel: IIPCChannel }): void {
    for (const [ticket, ends] of [...this.joined]) {
      const other = ends.find((end) => {
        return end !== opts.channel;
      });

      if (!ends.includes(opts.channel) || !other) {
        continue;
      }

      this.joined.delete(ticket);

      this.tell({ channel: other, ticket });
    }
  }
}
