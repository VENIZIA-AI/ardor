import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `type` of a handshake message between a host and the page in its iframe. */
export class ForeignFrameMessageTypes extends ConstClass {
  /** Frame to host: the framed page is ready, with its contract version. */
  static readonly CONNECT = 'ardor.frame.connect';
  /** Host to frame: carries the one `MessagePort` the channel runs on. */
  static readonly CONNECTED = 'ardor.frame.connected';
  /** Host to frame: the host refused the frame, with a `code` and a `message`. */
  static readonly CONNECT_ERROR = 'ardor.frame.connect_error';
}

/** Frame to host. */
export interface IForeignFrameConnectMessage {
  type: typeof ForeignFrameMessageTypes.CONNECT;
  contractVersion?: string;
}

/** Host to frame. */
export interface IForeignFrameConnectedMessage {
  type: typeof ForeignFrameMessageTypes.CONNECTED;
}

/** Host to frame. */
export interface IForeignFrameConnectErrorMessage {
  type: typeof ForeignFrameMessageTypes.CONNECT_ERROR;
  code: string;
  message: string;
}
