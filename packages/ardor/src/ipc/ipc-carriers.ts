import type { TIPCMessage } from './ipc-messages';

/** Receives every message that arrives at a carrier. */
export type TIPCMessageHandler = (opts: { message: TIPCMessage }) => void;

/** One end of the wire between two sides: it moves messages and knows nothing of commands or events. */
export interface IIPCCarrier {
  /** Sends one message to the other end; dropped when either end is closed. */
  send(opts: { message: TIPCMessage }): void;
  /** Answers the function that removes `handler`; on a closed carrier the handler is never called. */
  subscribe(opts: { handler: TIPCMessageHandler }): () => void;
  /**
   * Calls `handler` once, when this end closes, or in a microtask when it is already closed; answers the
   * function that removes it.
   */
  onClose(opts: { handler: () => void }): () => void;
  /** Closes this end once; a second call does nothing. */
  close(): void;
  /** Whether this end is closed. */
  readonly isClosed: boolean;
}

/** The handlers and the closed state every carrier keeps; a subclass moves the messages. */
export abstract class AbstractIPCCarrier implements IIPCCarrier {
  private readonly handlers = new Set<TIPCMessageHandler>();
  private readonly closeHandlers = new Set<() => void>();
  private closed = false;

  /** Whether this end is closed. */
  get isClosed(): boolean {
    return this.closed;
  }

  /** Sends one message to the other end. */
  abstract send(opts: { message: TIPCMessage }): void;

  /** Answers the function that removes `handler`; on a closed carrier the handler is never called. */
  subscribe(opts: { handler: TIPCMessageHandler }): () => void {
    const { handler } = opts;

    if (this.closed) {
      return () => {};
    }

    this.handlers.add(handler);

    return () => {
      this.handlers.delete(handler);
    };
  }

  /**
   * Calls `handler` once, when this end closes, or in a microtask when it is already closed; answers the
   * function that removes it.
   */
  onClose(opts: { handler: () => void }): () => void {
    const { handler } = opts;

    if (this.closed) {
      let isRemoved = false;

      queueMicrotask(() => {
        if (!isRemoved) {
          handler();
        }
      });

      return () => {
        isRemoved = true;
      };
    }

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
  protected deliver(opts: { message: TIPCMessage }): void {
    if (this.closed) {
      return;
    }

    const targets = [...this.handlers];

    for (const handler of targets) {
      handler(opts);
    }
  }
}

/**
 * The carrier of one page (FEDERATION): messages pass by reference to the other end, each in a microtask.
 * Nothing is cloned: args, results and event data cross as the same objects, so a mutation on one side is
 * seen on the other.
 */
export class DirectIPCCarrier extends AbstractIPCCarrier {
  // The class type, not IIPCCarrier: the peer's protected `deliver` is called.
  private peer: DirectIPCCarrier | undefined;

  /** Two connected ends: what one sends, the other receives. */
  static pair(): { parent: IIPCCarrier; child: IIPCCarrier } {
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
  send(opts: { message: TIPCMessage }): void {
    const { peer } = this;

    if (this.isClosed || !peer) {
      return;
    }

    queueMicrotask(() => {
      if (this.isClosed) {
        return;
      }

      peer.deliver(opts);
    });
  }
}
