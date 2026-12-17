import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

/** Where a mounted foreign application is in its life. */
export class ForeignStatuses extends ConstClass {
  static readonly IDLE = 'IDLE';
  static readonly MOUNTING = 'MOUNTING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly DETACHING = 'DETACHING';
}

/** One value of `ForeignStatuses`. */
export type TForeignStatus = TConstValue<typeof ForeignStatuses>;
