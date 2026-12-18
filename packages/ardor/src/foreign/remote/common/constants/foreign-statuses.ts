import { ConstClass } from '@venizia/ignis-helpers/common';

/** Where a foreign application stands between `mount` and `unmount`. */
export class ForeignStatuses extends ConstClass {
  static readonly IDLE = 'IDLE';
  static readonly MOUNTING = 'MOUNTING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly DETACHING = 'DETACHING';
}
