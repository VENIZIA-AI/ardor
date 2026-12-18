import type { IDuration } from '@venizia/ignis-helpers/common';

/** A remote loaded as code of the host's page; `entry` is the URL of its `mf-manifest.json`. */
export interface IForeignRemote {
  name: string;
  entry: string;
  contractVersion?: string;
  /** The default `invoke` timeout of this remote's channel: it beats the app's and a call's own beats it. */
  timeout?: IDuration;
}
