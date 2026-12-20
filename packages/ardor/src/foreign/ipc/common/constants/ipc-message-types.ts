import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `type` of a message between two transports. */
export class IPCMessageTypes extends ConstClass {
  /** Calls a command; the other side answers with `RESULT` or `ERROR` of the same `id`. */
  static readonly INVOKE = 'INVOKE';
  static readonly RESULT = 'RESULT';
  static readonly ERROR = 'ERROR';
  /** An event: fire and forget, no answer. */
  static readonly EMIT = 'EMIT';
}
