import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { IPCChannel } from '../../ipc/channel/channel.ts';
import {
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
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

/** The handle of a tunnel: a result that does not match the response schema of the callee's contract rejects with `422`. */
class TunnelHandle<T extends IIPCContract> extends IPCChannelHandle<IIPCContract, T> {
  private readonly contract: T;

  constructor(opts: { channel: IIPCChannel; contract: T }) {
    super({ channel: opts.channel });
    this.contract = opts.contract;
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

    await IPCSchema.validate({
      schema: entry.response.schema,
      value: result,
      subject: `result of command '${opts.command}'`,
    });

    return result;
  }
}

/** Tunnels between two federated remotes: the shell allocates, the two remotes talk straight through a `MessageChannel`. */
export class ForeignTunnel {
  /** The tunnels each shell channel has: the shell tells the survivor with `foreign.tunnel_close`. */
  private static readonly tunnels = new Map<IIPCChannel, Map<string, IIPCChannel>>();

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
    const waiting = new Set<MessagePort>();
    let isOn = true;

    channel.handle({
      command: IPCTunnelNames.OFFER,
      handler: ({ req }) => {
        const offer = toOffer(req.valid('args'));

        if (!isOn || !(accept?.({ from: offer.from, scope: offer.scope }) ?? true)) {
          offer.port.close();

          throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
        }

        waiting.add(offer.port);

        const timer = setTimeout(
          () => {
            waiting.delete(offer.port);
            offer.port.close();
          },
          ForeignDurations.check({
            name: 'ForeignTunnel',
            option: 'the ticket timeout',
            value: offer.timeout,
          }),
        );

        offer.port.onmessage = (event: MessageEvent) => {
          const { type, ticket, from, contractVersion } = Object(event.data);

          if (type !== IPCTunnelNames.HELLO) {
            return;
          }

          clearTimeout(timer);
          waiting.delete(offer.port);

          if (
            ticket !== offer.ticket ||
            from !== offer.from ||
            contractVersion !== contract.version
          ) {
            offer.port.postMessage({ type: IPCTunnelNames.DENIED });
            offer.port.close();

            return;
          }

          offer.port.postMessage({ type: IPCTunnelNames.READY });

          const tunnel = new IPCChannel({
            remote: offer.from,
            name: offer.to,
            via: IPCVias.TUNNEL,
            grants: () => {
              return offer.scope;
            },
            transport: new PortIPCTransport({ port: offer.port }),
          });

          ForeignTunnel.track({ shell: channel, ticket: offer.ticket, tunnel });
          onOpen?.({ from: offer.from, scope: offer.scope, channel: tunnel, shell: channel });
        };
      },
    });

    return () => {
      isOn = false;

      for (const port of waiting) {
        port.close();
      }

      waiting.clear();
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
  ): Promise<IIPCChannelHandle<IIPCContract, T>> {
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

    const tunnel = new IPCChannel({
      remote: to,
      name: from,
      via: IPCVias.TUNNEL,
      contract,
      transport: new PortIPCTransport({ port }),
    });

    ForeignTunnel.track({ shell: channel, ticket, tunnel });

    return new TunnelHandle({ channel: tunnel, contract });
  }

  private static track(opts: { shell: IIPCChannel; ticket: string; tunnel: IIPCChannel }): void {
    const { shell, ticket, tunnel } = opts;
    const held = ForeignTunnel.tunnels.get(shell) ?? new Map<string, IIPCChannel>();

    if (!ForeignTunnel.tunnels.has(shell)) {
      ForeignTunnel.tunnels.set(shell, held);
      shell.handle({
        command: IPCTunnelNames.CLOSE,
        handler: ({ req }) => {
          const closing = Reflect.get(Object(req.valid('args')), 'ticket');

          held.get(closing)?.close({ reason: IPCCloseReasons.HOST_CLOSED });
          held.delete(closing);
        },
      });
    }

    held.set(ticket, tunnel);
  }

  private static closeAll(opts: { shell: IIPCChannel }): void {
    const held = ForeignTunnel.tunnels.get(opts.shell)?.values() ?? [];

    for (const tunnel of held) {
      if (tunnel.status !== IPCChannelStatuses.CLOSED) {
        tunnel.close({ reason: IPCCloseReasons.HOST_CLOSED });
      }
    }

    ForeignTunnel.tunnels.delete(opts.shell);
  }
}
