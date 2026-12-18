import { createInstance } from '@module-federation/runtime';
import type { IDuration } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes, type IForeignRemote } from '../wire/index.ts';

/** What `ForeignFederation.remote` takes. */
export interface IForeignFederationRemoteOptions {
  name: string;
  /** The URL of the remote's `mf-manifest.json`: `http:` or `https:`. */
  entry: string;
  contractVersion?: string;
  timeout?: IDuration;
}

/** The module the remote build exposes; `ForeignApplication` is built for this key. */
const EXPOSED_MODULE = 'application';

/** Remotes built apart, loaded with Module Federation; the only place that imports its runtime. */
export class ForeignFederation {
  private static host: ReturnType<typeof createInstance> | undefined;

  /** A remote for the host's list; throws when `entry` is not an http(s) URL. */
  static remote(opts: IForeignFederationRemoteOptions): IForeignRemote {
    const { name, entry, contractVersion, timeout } = opts;

    if (!URL.canParse(entry) || !/^https?:$/.test(new URL(entry).protocol)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignFederation] the entry of "${name}" must be an http: or https: URL | give the URL of its mf-manifest.json`,
      });
    }

    return {
      name,
      contractVersion,
      timeout,
      load: async (context) => {
        const federation = ForeignFederation.instance();

        federation.registerRemotes([{ name, entry, type: 'module' }], { force: context.isFresh });

        const loaded: unknown = await federation.loadRemote(`${name}/${EXPOSED_MODULE}`);

        return loaded;
      },
    };
  }

  private static instance(): ReturnType<typeof createInstance> {
    ForeignFederation.host ??= createInstance({ name: 'ardor-host', remotes: [] });

    return ForeignFederation.host;
  }
}
