import type { TIPCRateLimit } from './types.ts';
import { ConstClass, DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';

/** Where a channel stands. */
export class IPCChannelStatuses extends ConstClass {
  static readonly CONNECTED = 'CONNECTED';
  /** Closed; `channel.reason` says why. */
  static readonly CLOSED = 'CLOSED';
}

/** Why a channel was closed. */
export class IPCCloseReasons extends ConstClass {
  /** This side closed the channel itself. */
  static readonly HOST_CLOSED = 'HOST_CLOSED';
  /** The other end, or its transport, closed. */
  static readonly PEER_CLOSED = 'PEER_CLOSED';
}

/** The `invoke` timeout of a channel that is given none, in milliseconds. */
export class IPCTimeouts extends ConstClass {
  static readonly DEFAULT_MS = 10 * DurationMultipliers.SECOND;
}

/** The logger scopes of the IPC layer. */
export class IPCLogScopes extends ConstClass {
  /** The logger scope of `IPCChannel`. */
  static readonly CHANNEL = 'IPCChannel';
}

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

/** The events ARDOR itself acts on between a host and a framed app. */
export class ForeignEvents extends ConstClass {
  /** Frame to host: the page changed; the host writes the history. */
  static readonly ROUTE = 'foreign.route';
  /** Host to frame: the user went Back or Forward, or opened a deep link. */
  static readonly NAVIGATE = 'foreign.navigate';
  /** Frame to host: the height the page needs, in pixels. */
  static readonly RESIZE = 'foreign.resize';
  /** Frame to host: an error the page wants the host to log. */
  static readonly ERROR = 'foreign.error';
}

/** The `type` of a message between two transports. */
export class IPCMessageTypes extends ConstClass {
  /** Calls a command; the other side answers with `RESULT` or `ERROR` of the same `id`. */
  static readonly INVOKE = 'INVOKE';
  static readonly RESULT = 'RESULT';
  static readonly ERROR = 'ERROR';
  /** An event: fire and forget, no answer. */
  static readonly EMIT = 'EMIT';
}

/** The limit of a channel, an app and a remote entry that name none: 100 messages in each second. */
export class IPCRateLimits {
  static readonly DEFAULT: TIPCRateLimit = {
    use: true,
    limit: 100,
    window: { value: 1, unit: DurationUnits.SECOND },
  };
}
