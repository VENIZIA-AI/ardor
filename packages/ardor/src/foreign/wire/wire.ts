import type { IIPCChannel } from '../ipc/common/types.ts';
import { type IIPCContract, IPCContract } from '../ipc/contracts/contract.ts';
import { ForeignCommands } from './common/constants/index.ts';
import type { IForeignMountOptions, IForeignRenderOptions } from './common/types.ts';

/** Reads the wire's `dom` and `basename` as ARDOR's `container` and `basePath`. */
export class ForeignWire {
  static toMount(opts: IForeignRenderOptions): IForeignMountOptions {
    const { dom, moduleName, basename, memoryRoute, ipc, ...props } = opts;

    return {
      container: dom,
      moduleName,
      ipc,
      basePath: basename ?? '/',
      props: memoryRoute ? { ...props, memoryRoute } : props,
    };
  }

  /** Serves `ForeignCommands.DESCRIBE` on the remote's end of the channel: the contract as `IPCContract.describe` writes it. */
  static serveContract(opts: { channel: IIPCChannel; contract: IIPCContract }): void {
    const { channel, contract } = opts;

    channel.handle({
      command: ForeignCommands.DESCRIBE,
      handler: () => {
        return IPCContract.describe({ contract });
      },
    });
  }
}
