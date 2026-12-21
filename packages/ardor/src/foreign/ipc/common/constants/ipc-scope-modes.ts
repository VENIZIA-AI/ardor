import { ConstClass } from '@venizia/ignis-helpers/common';

/** How a command's `scope.values` are read against what a caller was granted. */
export class IPCScopeModes extends ConstClass {
  /** Every value must be granted. */
  static readonly ALL = 'all';
  /** Some value must be granted. */
  static readonly ANY = 'any';
}
