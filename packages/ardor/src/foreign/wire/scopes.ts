import { ConstClass } from '@venizia/ignis-helpers/common';

/** The fixed names of the foreign layer: the name a remote calls its host by, and the logger scopes. */
export class ForeignScopes extends ConstClass {
  /** The `remote` of the remote's channel end: the name it calls the host by. Lower case on purpose: it is a wire value remotes see and compare, not a constant name. */
  static readonly HOST = 'host';
  /** The logger scope of `ForeignMount`. */
  static readonly MOUNT = 'ForeignMount';
  /** The logger scope of `ForeignLeave`. */
  static readonly LEAVE = 'ForeignLeave';
  /** The logger scope of `ForeignOutlet`. */
  static readonly OUTLET = 'ForeignOutlet';
}
