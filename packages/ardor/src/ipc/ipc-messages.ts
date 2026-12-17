import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';
import type { IIPCWireError } from './ipc-error-codes';

/** The `type` of a message between two carriers. */
export class IPCMessageTypes extends ConstClass {
  /** Calls a command; the other side answers with `RESULT` or `ERROR` of the same `id`. */
  static readonly INVOKE = 'INVOKE';
  static readonly RESULT = 'RESULT';
  static readonly ERROR = 'ERROR';
  /** An event: fire and forget, no answer. */
  static readonly EMIT = 'EMIT';
}

/** One of the message types. */
export type TIPCMessageType = TConstValue<typeof IPCMessageTypes>;

/** A call of `command`; `id` is unique among the calls still waiting on the sending side. */
export interface IIPCInvokeMessage {
  type: typeof IPCMessageTypes.INVOKE;
  id: string;
  command: string;
  args?: unknown;
}

/** The answer of the call `id`. */
export interface IIPCResultMessage {
  type: typeof IPCMessageTypes.RESULT;
  id: string;
  result?: unknown;
}

/** The failure of the call `id`. */
export interface IIPCErrorMessage {
  type: typeof IPCMessageTypes.ERROR;
  id: string;
  error: IIPCWireError;
}

/** An event and its data. */
export interface IIPCEmitMessage {
  type: typeof IPCMessageTypes.EMIT;
  event: string;
  data?: unknown;
}

/** Every message a carrier moves, told apart by `type`. */
export type TIPCMessage =
  | IIPCInvokeMessage
  | IIPCResultMessage
  | IIPCErrorMessage
  | IIPCEmitMessage;
