import type { TIPCMessage } from '../common/types.ts';

/** Receives every message that arrives at a transport. */
export type TIPCMessageHandler = (opts: {
  message: TIPCMessage;
  transfer?: Transferable[];
}) => void;

/** One end of the wire between two sides: it moves messages and knows nothing of commands or events. */
export interface IIPCTransport {
  /**
   * Sends one message to the other end; dropped when either end is closed. `transfer` moves the objects it names
   * (a `MessagePort`) instead of copying them; a transport that shares objects by reference ignores it.
   */
  send(opts: { message: TIPCMessage; transfer?: Transferable[] }): void;
  /** Answers the function that removes `handler`; on a closed transport the handler is never called. */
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

/** The handlers and the closed state every transport keeps; a subclass moves the messages. */
export abstract class AbstractIPCTransport implements IIPCTransport {
  private readonly handlers = new Set<TIPCMessageHandler>();
  private readonly closeHandlers = new Set<() => void>();
  private closed = false;

  /** Whether this end is closed. */
  get isClosed(): boolean {
    return this.closed;
  }

  /** Sends one message to the other end. */
  abstract send(opts: { message: TIPCMessage; transfer?: Transferable[] }): void;

  /** Answers the function that removes `handler`; on a closed transport the handler is never called. */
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

  /** Hands an arrived message to every handler; a closed transport drops it. */
  protected deliver(opts: { message: TIPCMessage; transfer?: Transferable[] }): void {
    if (this.closed) {
      return;
    }

    const targets = [...this.handlers];

    for (const handler of targets) {
      handler(opts);
    }
  }
}
