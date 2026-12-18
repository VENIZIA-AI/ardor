import { IPCLogScopes, IPCMessageTypes } from '../common/constants/index.ts';
import type { TIPCMessage } from '../common/types.ts';
import { AbstractIPCTransport } from './transport.ts';
import { LoggerFactory } from '@venizia/ignis-helpers/core';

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

  constructor(opts: { port: MessagePort }) {
    super();
    this.port = opts.port;

    this.port.onmessage = (event: MessageEvent) => {
      if (isMessage(event.data)) {
        this.deliver({ message: event.data });
      }
    };
  }

  /** Dropped without a sound when this end is closed. */
  send(opts: { message: TIPCMessage }): void {
    if (this.isClosed) {
      return;
    }

    try {
      this.port.postMessage(opts.message);
    } catch (error) {
      LoggerFactory.getLogger([IPCLogScopes.CHANNEL]).warn(
        'A message could not be cloned and was dropped | Error: %o',
        error,
      );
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
