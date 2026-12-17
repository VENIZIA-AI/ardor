import type { TIPCMessage } from './ipc-messages';

/** Receives every message that arrives at a carrier. */
export type TIPCMessageHandler = (message: TIPCMessage) => void;

/** One end of the wire between two sides: it moves messages and knows nothing of commands or events. */
export interface IIPCCarrier {
  send(message: TIPCMessage): void;
  /** Answers the function that removes `handler`. */
  subscribe(handler: TIPCMessageHandler): () => void;
  /** Calls `handler` once, when this end closes; answers the function that removes it. */
  onClose(handler: () => void): () => void;
  close(): void;
  readonly isClosed: boolean;
}

/** The handlers and the closed state every carrier keeps; a subclass moves the messages. */
export abstract class AbstractIPCCarrier implements IIPCCarrier {
  private readonly handlers = new Set<TIPCMessageHandler>();
  private readonly closeHandlers = new Set<() => void>();
  private closed = false;

  get isClosed(): boolean {
    return this.closed;
  }

  abstract send(message: TIPCMessage): void;

  subscribe(handler: TIPCMessageHandler): () => void {
    this.handlers.add(handler);

    return () => {
      this.handlers.delete(handler);
    };
  }

  onClose(handler: () => void): () => void {
    this.closeHandlers.add(handler);

    return () => {
      this.closeHandlers.delete(handler);
    };
  }

  /** Closes this end once; a second call does nothing. */
  close(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;
    this.handlers.clear();

    const targets = [...this.closeHandlers];

    this.closeHandlers.clear();

    for (const handler of targets) {
      handler();
    }
  }

  /** Hands an arrived message to every handler; a closed carrier drops it. */
  protected deliver(message: TIPCMessage): void {
    if (this.closed) {
      return;
    }

    const targets = [...this.handlers];

    for (const handler of targets) {
      handler(message);
    }
  }
}

/**
 * The carrier of one page (FEDERATION): messages pass by reference to the other end, each in a microtask.
 * Nothing is cloned: args, results and event data cross as the same objects, so a mutation on one side is
 * seen on the other.
 */
export class DirectIPCCarrier extends AbstractIPCCarrier {
  private peer: DirectIPCCarrier | undefined;

  /** Two connected ends: what one sends, the other receives. */
  static pair(): { parent: DirectIPCCarrier; child: DirectIPCCarrier } {
    const parent = new DirectIPCCarrier();
    const child = new DirectIPCCarrier();

    parent.peer = child;
    child.peer = parent;

    return { parent, child };
  }

  /** Closes this end and the other end. */
  override close(): void {
    if (this.isClosed) {
      return;
    }

    super.close();
    this.peer?.close();
  }

  /** Dropped without a sound when this end or the other end is closed. */
  send(message: TIPCMessage): void {
    const { peer } = this;

    if (this.isClosed || !peer) {
      return;
    }

    queueMicrotask(() => {
      if (this.isClosed) {
        return;
      }

      peer.deliver(message);
    });
  }
}
