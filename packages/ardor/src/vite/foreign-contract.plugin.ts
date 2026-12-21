import type { Plugin } from 'vite';
import { type IIPCContract, IPCContract } from '../foreign/ipc/contracts/contract.ts';

/** The options of the `foreignContract` plugin. */
export interface IForeignContractOptions {
  /** The contract the app exposes. Its file may import only its schemas and constants, because the Vite config imports it. */
  contract: IIPCContract;
}

/**
 * Writes `foreign-contract.json` into the build: `IPCContract.describe` of the contract without `callers`
 * (the file is served at the deployed URL, so it does not say who may call), so a coding agent reads what the app
 * offers from the repository or the deployed URL without running it. Throws when a
 * description of the contract is blank.
 *
 * @example
 * ```ts
 * import { foreignContract } from '@venizia/ardor/vite';
 * import { defineConfig } from 'vite';
 * import { InventoryContract } from './src/contract.ts';
 *
 * export default defineConfig({ plugins: [foreignContract({ contract: InventoryContract })] });
 * ```
 */
export const foreignContract = (opts: IForeignContractOptions): Plugin => {
  const { commands, ...rest } = IPCContract.describe({ contract: opts.contract });
  const description = {
    ...rest,
    commands: commands.map(({ callers: _callers, ...entry }) => {
      return entry;
    }),
  };
  const source = `${JSON.stringify(description, null, 2)}\n`;

  return {
    name: 'ardor:foreign-contract',

    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'foreign-contract.json', source });
    },
  };
};
