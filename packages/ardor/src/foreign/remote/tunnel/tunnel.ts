import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import { IPCChannel } from '../../ipc/channel/channel.ts';
import {
  IPCCloseReasons,
  IPCErrorCodes,
  IPCLogScopes,
  IPCVias,
} from '../../ipc/common/constants/index.ts';
import { IPCTunnelNames } from '../../ipc/common/constants/ipc-tunnel-names.ts';
import { IPCErrorFactory } from '../../ipc/common/errors.ts';
import type {
  IIPCChannel,
  TCommandOf,
  TIPCCommandNames,
  TIPCInvokeOptions,
} from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import { IPCSchema } from '../../ipc/contracts/schema.ts';
import { IPCChannelHandle } from '../../ipc/handle/channel.handle.ts';
import type { IIPCChannelHandle } from '../../ipc/handle/channel.handle.ts';
import { PortIPCTransport } from '../../ipc/transports/port.transport.ts';
import { ForeignDurations } from '../../wire/durations.ts';
import type { TForeignTunnelServe } from '../common/types.ts';

/** What a callee hears when a tunnel opens: who calls, the scopes it holds here, and the channel to serve it on. */
export interface IForeignTunnelOpened {
  from: string;
  scope: readonly string[];
  /** The remote's channel to the shell this tunnel was offered on: it tells which mount the tunnel belongs to. */
  shell: IIPCChannel;
  /** Serve the commands of this tunnel on it (`handle`): it answers no built-in and no command without a `scope`. */
  channel: IIPCChannel;
}

/** Options of `ForeignTunnel.serve`. */
export interface IForeignTunnelServeOptions {
  /** Answers whether this remote takes the tunnel; the shell already granted `scope`. A tunnel is taken when absent. */
  accept?: (opts: { from: string; scope: readonly string[] }) => boolean;
  /** Called once a tunnel is open; a tunnel nobody serves on answers every call `501`. */
  onOpen?: (opts: IForeignTunnelOpened) => void;
}

/** Options of `ForeignTunnel.open`. */
export interface IForeignTunnelOpenOptions<T extends IIPCContract> {
  /** The remote's end of the channel to the shell. */
  channel: IIPCChannel;
  /** The name of the other remote, as in the shell's list. */
  to: string;
  /** The contract of the other remote: its `version` must be the one it states, and its response schemas check every result. */
  contract: T;
}

interface IOffer {
  from: string;
  to: string;
  scope: string[];
  ticket: string;
  port: MessagePort;
  timeout: IDuration;
}

interface ITunnelAnswer {
  ticket: string;
  from: string;
  scope: string[];
  timeout: IDuration;
  port: MessagePort;
}

const isText = (value: unknown): value is string => {
  return typeof value === 'string' && value.length > 0;
};

const isPort = (value: unknown): value is MessagePort => {
  return typeof Reflect.get(Object(value), 'postMessage') === 'function';
};

const toOffer = (value: unknown): IOffer => {
  const { from, to, scope, ticket, port, timeout } = Object(value);

  if (
    !isText(from) ||
    !isText(to) ||
    !isText(ticket) ||
    !Array.isArray(scope) ||
    !isPort(port) ||
    typeof timeout !== 'object'
  ) {
    throw IPCErrorFactory.create({ code: IPCErrorCodes.INVALID });
  }

  return { from, to, scope: scope.filter(isText), ticket, port, timeout };
};

/**
 * The compiler cannot see that the output of a response schema is the result type its contract gives the command, so
 * this is the one place that says so, as `IPCChannel.invoke<R>` does for a call.
 */
const isOutputOf = <R>(_value: unknown): _value is R => {
  return true;
};

/** The handle of a tunnel to the callee's contract: `close` ends it. */
export interface IForeignTunnelHandle<T extends IIPCContract> extends IIPCChannelHandle<
  IIPCContract,
  T
> {
  /** Closes the tunnel: calls on it reject with `503 ipc.channel_closed` from then on. */
  close(): void;
}

/** The handle of a tunnel: a result is the value the response schema of the callee's contract answers, or the call rejects with `422`. */
class TunnelHandle<T extends IIPCContract>
  extends IPCChannelHandle<IIPCContract, T>
  implements IForeignTunnelHandle<T>
{
  private readonly contract: T;

  constructor(opts: { channel: IIPCChannel; contract: T }) {
    super({ channel: opts.channel });
    this.contract = opts.contract;
  }

  close(): void {
    this.channel?.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  override async invoke<N extends TIPCCommandNames<T>>(
    opts: TIPCInvokeOptions<T, N>,
  ): Promise<TCommandOf<T, N>['result']> {
    const result = await super.invoke(opts);
    const entry = Object.values(this.contract.commands).find((command) => {
      return command.command === opts.command;
    });

    if (!entry) {
      return result;
    }

    const output = await IPCSchema.validate({
      schema: entry.response.schema,
      value: result,
      subject: `result of command '${opts.command}'`,
    });

    if (isOutputOf<TCommandOf<T, N>['result']>(output)) {
      return output;
    }

    return result;
  }
}

/** Tunnels between two federated remotes: the shell allocates, the two remotes talk straight through a `MessageChannel`. */
export class ForeignTunnel {
  /** What ends each tunnel, open or still waiting for its `HELLO`, by ticket, for each shell channel: the shell's `foreign.tunnel_close` and `stop` run them. Weak, so a shell channel that is gone keeps nothing. */
  private static readonly enders = new WeakMap<IIPCChannel, Map<string, () => void>>();

  /**
   * What a remote hands `ForeignApplication.from` or `fromArdor` as `tunnel` to take tunnels: it answers
   * `foreign.tunnel_offer`, waits for the caller's `HELLO` and hands the open tunnel to `onOpen` (`fromArdor` serves the
   * commands of its IPC controllers by itself).
   */
  static serve(opts: IForeignTunnelServeOptions = {}): TForeignTunnelServe {
    return (served) => {
      return ForeignTunnel.listen({
        ...served,
        accept: opts.accept,
        onOpen: served.onOpen ?? opts.onOpen,
      });
    };
  }

  private static listen(opts: {
    channel: IIPCChannel;
    contract: IIPCContract;
    accept?: IForeignTunnelServeOptions['accept'];
    onOpen?: IForeignTunnelServeOptions['onOpen'];
  }): () => void {
    const { channel, contract, accept, onOpen } = opts;
    let isOn = true;

    channel.handle({
      command: IPCTunnelNames.OFFER,
      handler: ({ req }) => {
        const offer = toOffer(req.valid('args'));

        if (!isOn || !(accept?.({ from: offer.from, scope: offer.scope }) ?? true)) {
          offer.port.close();

          throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
        }

        const timer = setTimeout(
          () => {
            ForeignTunnel.ender({ shell: channel }).delete(offer.ticket);
            offer.port.close();
          },
          ForeignDurations.check({
            name: 'ForeignTunnel',
            option: 'the ticket timeout',
            value: offer.timeout,
          }),
        );

        ForeignTunnel.ender({ shell: channel }).set(offer.ticket, () => {
          clearTimeout(timer);
          offer.port.close();
        });

        offer.port.onmessage = (event: MessageEvent) => {
          const { type, ticket, from, contractVersion } = Object(event.data);

          if (type !== IPCTunnelNames.HELLO) {
            return;
          }

          clearTimeout(timer);
          ForeignTunnel.ender({ shell: channel }).delete(offer.ticket);

          if (
            ticket !== offer.ticket ||
            from !== offer.from ||
            contractVersion !== contract.version
          ) {
            offer.port.postMessage({ type: IPCTunnelNames.DENIED });
            offer.port.close();

            return;
          }

          const transport = new PortIPCTransport({ port: offer.port });
          const tunnel = new IPCChannel({
            remote: offer.from,
            name: offer.to,
            via: IPCVias.TUNNEL,
            grants: () => {
              return offer.scope;
            },
            transport,
          });

          try {
            onOpen?.({ from: offer.from, scope: offer.scope, channel: tunnel, shell: channel });
          } catch (error) {
            offer.port.postMessage({ type: IPCTunnelNames.DENIED });
            tunnel.close({ reason: IPCCloseReasons.HOST_CLOSED });
            LoggerFactory.getLogger([IPCLogScopes.CHANNEL]).warn(
              'A tunnel from %s was not opened: onOpen failed | Error: %o',
              offer.from,
              error,
            );

            return;
          }

          ForeignTunnel.track({ shell: channel, ticket: offer.ticket, tunnel, transport });
          offer.port.postMessage({ type: IPCTunnelNames.READY });
        };
      },
    });

    ForeignTunnel.ender({ shell: channel });

    return () => {
      isOn = false;
      ForeignTunnel.closeAll({ shell: channel });
    };
  }

  /**
   * Opens a tunnel to the remote `to`: asks the shell, then proves itself to the callee with the ticket. Answers the
   * callee's contract as a channel handle; a result that does not match its response schema rejects with `422`.
   * Rejects with what the shell refused, or `409 ipc.tunnel_failed` when the callee denies or does not answer.
   */
  static async open<T extends IIPCContract>(
    opts: IForeignTunnelOpenOptions<T>,
  ): Promise<IForeignTunnelHandle<T>> {
    const { channel, to, contract } = opts;
    const answer: ITunnelAnswer = await channel.invoke({
      command: IPCTunnelNames.TUNNEL,
      args: { to },
    });
    const { port, ticket, from } = answer;
    const ready = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(
        () => {
          resolve(false);
        },
        ForeignDurations.check({
          name: 'ForeignTunnel',
          option: 'the ticket timeout',
          value: answer.timeout,
        }),
      );

      port.onmessage = (event: MessageEvent) => {
        clearTimeout(timer);
        resolve(Reflect.get(Object(event.data), 'type') === IPCTunnelNames.READY);
      };

      port.postMessage({
        type: IPCTunnelNames.HELLO,
        ticket,
        from,
        contractVersion: contract.version,
      });
    });

    if (!ready) {
      port.close();

      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        messageCode: IPCTunnelNames.FAILED,
        message: '[IPC] the tunnel did not open | check the contract version',
      });
    }

    const transport = new PortIPCTransport({ port });
    const tunnel = new IPCChannel({
      remote: to,
      name: from,
      via: IPCVias.TUNNEL,
      contract,
      transport,
    });

    ForeignTunnel.track({ shell: channel, ticket, tunnel, transport });

    return new TunnelHandle({ channel: tunnel, contract });
  }

  /** The enders of a shell channel; the first call also serves its `foreign.tunnel_close`. */
  private static ender(opts: { shell: IIPCChannel }): Map<string, () => void> {
    const { shell } = opts;
    const held = ForeignTunnel.enders.get(shell) ?? new Map<string, () => void>();

    if (!ForeignTunnel.enders.has(shell)) {
      ForeignTunnel.enders.set(shell, held);
      shell.handle({
        command: IPCTunnelNames.CLOSE,
        handler: ({ req }) => {
          const ticket = Reflect.get(Object(req.valid('args')), 'ticket');

          held.get(ticket)?.();
          held.delete(ticket);
        },
      });
    }

    return held;
  }

  private static track(opts: {
    shell: IIPCChannel;
    ticket: string;
    tunnel: IPCChannel;
    transport: PortIPCTransport;
  }): void {
    const { shell, ticket, tunnel, transport } = opts;
    const held = ForeignTunnel.ender({ shell });

    held.set(ticket, () => {
      tunnel.close({ reason: IPCCloseReasons.HOST_CLOSED });
    });
    transport.onClose({
      handler: () => {
        held.delete(ticket);
      },
    });
  }

  private static closeAll(opts: { shell: IIPCChannel }): void {
    const held = ForeignTunnel.enders.get(opts.shell);

    const ends = [...(held?.values() ?? [])];

    for (const end of ends) {
      end();
    }

    held?.clear();
  }
}
