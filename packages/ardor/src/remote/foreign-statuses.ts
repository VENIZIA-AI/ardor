import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

export class ForeignStatuses extends ConstClass {
  static readonly IDLE = 'IDLE';
  static readonly MOUNTING = 'MOUNTING';
  static readonly MOUNTED = 'MOUNTED';
  static readonly DETACHING = 'DETACHING';
}

export type TForeignStatus = TConstValue<typeof ForeignStatuses>;
