import { ConstClass } from '@venizia/ignis-helpers/common';

/**
 * The names a tunnel runs on, apart from the shared constants so only code that opens or takes a tunnel carries
 * them. The first three are commands: `TUNNEL` a remote calls on the shell, `OFFER` and `CLOSE` the shell calls on a
 * remote. The others are the first messages on the tunnel's own port: the caller's `HELLO`, the callee's answer.
 */
export class IPCTunnelNames extends ConstClass {
  static readonly TUNNEL = 'foreign.tunnel';
  static readonly OFFER = 'foreign.tunnel_offer';
  static readonly CLOSE = 'foreign.tunnel_close';
  static readonly HELLO = 'ardor.tunnel.hello';
  static readonly READY = 'ardor.tunnel.ready';
  static readonly DENIED = 'ardor.tunnel.denied';
  /** `409`: the tunnel was granted but its handshake failed: another contract version, an expired ticket, no answer. */
  static readonly FAILED = 'ipc.tunnel_failed';
}
