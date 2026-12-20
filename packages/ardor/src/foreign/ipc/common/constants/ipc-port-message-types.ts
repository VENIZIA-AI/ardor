import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `type` of a keep-alive message on a port: the transport answers and counts it, a channel never sees it. */
export class IPCPortMessageTypes extends ConstClass {
  static readonly PING = 'PING';
  static readonly PONG = 'PONG';
}
