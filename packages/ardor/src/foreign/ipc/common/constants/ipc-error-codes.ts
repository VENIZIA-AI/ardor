import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `messageCode` of an error the IPC channel raises or rebuilds from the wire. */
export class IPCErrorCodes extends ConstClass {
  static readonly CHANNEL_CLOSED = 'ipc.channel_closed';
  static readonly COMMAND_UNKNOWN = 'ipc.command_unknown';
  static readonly COMMAND_FORBIDDEN = 'ipc.command_forbidden';
  static readonly HANDLER_FAILED = 'ipc.handler_failed';
  static readonly TIMEOUT = 'ipc.timeout';
  static readonly CANCELLED = 'ipc.cancelled';
  static readonly INVALID = 'ipc.invalid';
  /** The other side sent more calls in a window than the limit allows. */
  static readonly RATE_LIMITED = 'ipc.rate_limited';
  /** Raised while handlers are wired, never on the wire: two sources serve one command. */
  static readonly COMMAND_DUPLICATE = 'ipc.command_duplicate';
}
