import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { IPCLogScopes, IPCMessageTypes, IPCPortMessageTypes } from '../common/constants/index.ts';
import type { TIPCMessage } from '../common/types.ts';
import { AbstractIPCTransport } from './transport.ts';

const isMessage = (value: unknown): value is TIPCMessage => {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'type') === 'string' &&
    IPCMessageTypes.isValid(Reflect.get(value, 'type'))
  );
};

/**
 * The transport of a `MessagePort` (an iframe): messages are structured clones. A message that cannot be cloned is
 * logged and dropped, so the call that sent it ends with its timeout. What arrives without the shape of a message is
 * dropped: the other end is not trusted.
 */
export class PortIPCTransport extends AbstractIPCTransport {
  private readonly port: MessagePort;

  /**
   * `onPong` hears every `PONG`. With `isAnsweringPing` a `PING` is answered with a `PONG` by the transport itself:
   * only the framed page's end does, so the host never answers a page's `PING`.
   */
  constructor(opts: { port: MessagePort; onPong?: () => void; isAnsweringPing?: boolean }) {
    super();
    this.port = opts.port;

    this.port.onmessage = (event: MessageEvent) => {
      const type: unknown = Reflect.get(Object(event.data), 'type');

      if (type === IPCPortMessageTypes.PING) {
        if (opts.isAnsweringPing && !this.isClosed) {
          this.port.postMessage({ type: IPCPortMessageTypes.PONG });
        }

        return;
      }

      if (type === IPCPortMessageTypes.PONG) {
        opts.onPong?.();

        return;
      }

      if (isMessage(event.data)) {
        this.deliver({ message: event.data });
      }
    };
  }

  /** Dropped without a sound when this end is closed. */
  send(opts: { message: TIPCMessage; transfer?: Transferable[] }): void {
    if (this.isClosed) {
      return;
    }

    try {
      this.port.postMessage(opts.message, opts.transfer ?? []);
    } catch (error) {
      LoggerFactory.getLogger([IPCLogScopes.CHANNEL]).warn(
        'A message could not be cloned and was dropped | Error: %o',
        error,
      );
    }
  }

  /** Sends a `PING`; the other end answers with a `PONG`. */
  ping(): void {
    if (!this.isClosed) {
      this.port.postMessage({ type: IPCPortMessageTypes.PING });
    }
  }

  /** Closes this end and the port. */
  override close(): void {
    if (this.isClosed) {
      return;
    }

    this.port.onmessage = null;
    this.port.close();
    super.close();
  }
}
