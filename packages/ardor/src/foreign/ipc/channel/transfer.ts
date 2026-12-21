/**
 * What a handler answers when its result carries objects that must be moved, not copied (a `MessagePort`): the channel
 * sends `result` with `transfer` as the transfer list. Only the tunnel built-ins use it; nothing scans a result.
 */
export class IPCTransfer {
  readonly result: unknown;
  readonly transfer: Transferable[];

  constructor(opts: { result: unknown; transfer: Transferable[] }) {
    this.result = opts.result;
    this.transfer = opts.transfer;
  }
}
