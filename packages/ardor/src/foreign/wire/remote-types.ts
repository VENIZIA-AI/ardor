import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

/** How a remote is carried into the host: loaded as code of the same page, or shown in its own document. */
export class ForeignRemoteTypes extends ConstClass {
  static readonly FEDERATION = 'FEDERATION';
  static readonly FRAME = 'FRAME';
}

export type TForeignRemoteType = TConstValue<typeof ForeignRemoteTypes>;
