import { ConstClass } from '@venizia/ignis-helpers/common';

/** The HTML attributes a foreign application relies on. */
export class ForeignAttributes extends ConstClass {
  /** Carried by a remote's container; its value is the remote's name. */
  static readonly SCOPE = 'data-foreign-scope';
}
