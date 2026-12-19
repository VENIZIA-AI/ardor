import { createInstance } from '@module-federation/runtime';
import { HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import type { TIPCRateLimit } from '../ipc/common/types.ts';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes, type IForeignRemote } from '../wire/index.ts';

/** What `ForeignFederation.remote` takes. */
export interface IForeignFederationRemoteOptions {
  name: string;
  /** The URL of the remote's `mf-manifest.json`: `http:` or `https:`. */
  entry: string;
  contractVersion?: string;
  timeout?: IDuration;
  /** The limit of this remote's channel; replaces the server's. */
  rateLimit?: TIPCRateLimit;
  /** How long this remote has to answer the leave check; beats the app's, a call's own beats it. */
  leaveTimeout?: IDuration;
  /**
   * The module the remote build exposes, written as the build writes it (`./application` or `application`). The remote
   * must be an ES module build. @default './application'
   */
  expose?: string;
}

/** The module the remote build exposes; `ForeignApplication` is built for this key. */
const EXPOSED_MODULE = './application';

/** Remotes built apart, loaded with Module Federation; the only place that imports its runtime. */
export class ForeignFederation {
  /** A remote for the host's list; throws when `entry` is not an http(s) URL. */
  static remote(opts: IForeignFederationRemoteOptions): IForeignRemote {
    const { name, entry, contractVersion, timeout, rateLimit, leaveTimeout } = opts;
    const expose = (opts.expose ?? EXPOSED_MODULE).replace(/^\.\//, '');

    if (expose === '') {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[ForeignFederation] expose of "${name}" is empty | give the module the remote build exposes, such as './application'`,
      });
    }

    if (!URL.canParse(entry) || !/^https?:$/.test(new URL(entry).protocol)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignFederation] the entry of "${name}" must be an http: or https: URL | give the URL of its mf-manifest.json`,
      });
    }

    let federation: ReturnType<typeof createInstance> | undefined;

    return {
      name,
      ...(contractVersion === undefined ? {} : { contractVersion }),
      ...(timeout === undefined ? {} : { timeout }),
      ...(rateLimit === undefined ? {} : { rateLimit }),
      ...(leaveTimeout === undefined ? {} : { leaveTimeout }),
      load: async (context) => {
        federation ??= createInstance({ name: `ardor-${name}`, remotes: [] });

        federation.registerRemotes([{ name, entry, type: 'module' }], { force: context.isFresh });

        const loaded: unknown = await federation.loadRemote(`${name}/${expose}`);

        return loaded;
      },
    };
  }
}
