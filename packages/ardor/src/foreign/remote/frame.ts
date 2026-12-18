import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { IPC_DEFAULT_TIMEOUT_MS, IPCChannel, type IIPCChannel } from '../ipc/channel.ts';
import { PortIPCCarrier } from '../ipc/port-carrier.ts';
import { ForeignErrorCodes, ForeignFrameMessageTypes, ForeignScopes } from '../wire/index.ts';

/** What `ForeignFrame.connect` takes. */
export interface IForeignFrameConnectOptions {
  /** The version of the contract this page was built against; the host compares it with its list entry. */
  contractVersion?: string;
}

/** The framed page's side of an iframe remote. */
export class ForeignFrame {
  /**
   * Answers the host's handshake and gives the page its end of the channel, to pass to `IPCChannelProvider`.
   * Rejects with `503 foreign.frame_unreachable` when the page is not in a frame or the host does not answer
   * in time, and with `409 foreign.contract_mismatch` when the host refuses the contract version.
   */
  static connect(opts?: IForeignFrameConnectOptions): Promise<IIPCChannel> {
    const host = globalThis.parent;

    if (!host || host === globalThis.window) {
      return Promise.reject(
        getError({
          statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
          messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
          message:
            '[ForeignFrame] this page is not inside a frame | open it from a host that lists it with ForeignFrame.remote',
        }),
      );
    }

    return new Promise<IIPCChannel>((resolve, reject) => {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
        reject(
          getError({
            statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
            messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
            message:
              '[ForeignFrame] the host did not answer in time | check that the host lists this page with ForeignFrame.remote',
          }),
        );
      }, IPC_DEFAULT_TIMEOUT_MS);

      const listener = (event: MessageEvent): void => {
        if (event.source !== host) {
          return;
        }

        const data: unknown = event.data;

        if (typeof data !== 'object' || data === null) {
          return;
        }

        const type: unknown = Reflect.get(data, 'type');

        if (type === ForeignFrameMessageTypes.CONNECT_ERROR) {
          clearTimeout(timer);
          controller.abort();
          reject(
            getError({
              statusCode: HTTP.ResultCodes.RS_4.Conflict,
              messageCode: ForeignErrorCodes.CONTRACT_MISMATCH,
              message: String(Reflect.get(data, 'message')),
            }),
          );

          return;
        }

        const [port] = event.ports;

        if (type !== ForeignFrameMessageTypes.CONNECTED || !port) {
          return;
        }

        clearTimeout(timer);
        controller.abort();
        resolve(
          new IPCChannel({
            remote: ForeignScopes.HOST,
            carrier: new PortIPCCarrier({ port }),
          }),
        );
      };

      globalThis.addEventListener('message', listener, { signal: controller.signal });
      host.postMessage(
        { type: ForeignFrameMessageTypes.CONNECT, contractVersion: opts?.contractVersion },
        '*',
      );
    });
  }
}
