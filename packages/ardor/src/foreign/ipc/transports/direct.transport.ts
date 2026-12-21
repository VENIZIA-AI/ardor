import type { TIPCMessage } from '../common/types.ts';
import { AbstractIPCTransport } from './transport.ts';
import type { IIPCTransport } from './transport.ts';

/**
 * The transport of one page (FEDERATION): messages pass by reference to the other end, each in a microtask.
 * Nothing is cloned: args, results and event data cross as the same objects, so a mutation on one side is
 * seen on the other. A `transfer` list goes to the other end's handlers, so a relay can pass it on.
 */
export class DirectIPCTransport extends AbstractIPCTransport {
  // The class type, not IIPCTransport: the peer's protected `deliver` is called.
  private peer: DirectIPCTransport | undefined;

  /** Two connected ends: what one sends, the other receives. */
  static pair(): { parent: IIPCTransport; child: IIPCTransport } {
    const parent = new DirectIPCTransport();
    const child = new DirectIPCTransport();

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
  send(opts: { message: TIPCMessage; transfer?: Transferable[] }): void {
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
