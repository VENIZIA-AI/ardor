import { mock } from 'bun:test';

import type { IDuration } from '@venizia/ignis-helpers/common';

import type {
  IForeignDestroyOptions,
  IForeignProvider,
  IForeignRenderOptions,
  TForeignRemote,
} from '../../../foreign/wire/index.ts';
import { ForeignRemoteTypes } from '../../../foreign/wire/index.ts';
import type { IForeignRemotesLike } from '../../../foreign/host/types.ts';

/** A provider that records its calls; `onRender` runs inside `render`. */
export const makeProvider = (opts: {
  contractVersion?: string;
  onRender?: (render: IForeignRenderOptions) => void | Promise<void>;
  renderError?: Error;
}) => {
  const render = mock(async (renderOptions: IForeignRenderOptions): Promise<void> => {
    if (opts.renderError) {
      throw opts.renderError;
    }

    renderOptions.dom.append(document.createElement('span'));
    await opts.onRender?.(renderOptions);
  });
  const destroy = mock((destroyOptions: IForeignDestroyOptions): void => {
    destroyOptions.dom.replaceChildren();
  });
  const provider: IForeignProvider = { contractVersion: opts.contractVersion, render, destroy };

  return { provider, render, destroy };
};

/** A loader that serves `providers` by remote name and entries by `entries`. */
export const makeRemotes = (opts: {
  providers: Record<string, IForeignProvider>;
  contractVersions?: Record<string, string>;
  timeouts?: Record<string, IDuration>;
  /** Holds every load until it settles, so a test can look at the loading state. */
  gate?: Promise<void>;
}): IForeignRemotesLike => {
  return {
    get: (getOptions) => {
      const entry: TForeignRemote = {
        type: ForeignRemoteTypes.FEDERATION,
        name: getOptions.remote,
        entry: 'http://localhost/remote.js',
        contractVersion: opts.contractVersions?.[getOptions.remote],
        timeout: opts.timeouts?.[getOptions.remote],
      };

      return Promise.resolve(entry);
    },
    load: (loadOptions) => {
      const provider = opts.providers[loadOptions.remote];

      if (!provider) {
        return Promise.reject(new Error(`no provider for ${loadOptions.remote}`));
      }

      const factory = () => {
        return provider;
      };

      if (opts.gate) {
        return opts.gate.then(() => {
          return factory;
        });
      }

      return Promise.resolve(factory);
    },
  };
};
