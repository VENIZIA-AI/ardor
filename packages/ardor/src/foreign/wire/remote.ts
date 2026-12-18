import type { IDuration } from '@venizia/ignis-helpers/common';
import type { ForeignRemoteTypes } from './remote-types.ts';

/** A remote loaded as code of the host's page; `entry` is the URL of its `mf-manifest.json`. */
export interface IForeignFederationRemote {
  type: typeof ForeignRemoteTypes.FEDERATION;
  name: string;
  entry: string;
  contractVersion?: string;
  /** The default `invoke` timeout of this remote's channel: it beats the app's and a call's own beats it. */
  timeout?: IDuration;
}

/** A remote shown in an iframe; `origin` is the origin of `url`. */
export interface IForeignFrameRemote {
  type: typeof ForeignRemoteTypes.FRAME;
  name: string;
  url: string;
  origin: string;
  contractVersion?: string;
}

/** One entry of the remote list, told apart by its `type`. */
export type TForeignRemote = IForeignFederationRemote | IForeignFrameRemote;
