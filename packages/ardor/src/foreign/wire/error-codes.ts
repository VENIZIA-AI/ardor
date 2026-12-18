import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `messageCode` of an error a foreign application raises. */
export class ForeignErrorCodes extends ConstClass {
  static readonly REMOTE_UNKNOWN = 'foreign.remote_unknown';
  static readonly REMOTE_NOT_FEDERATION = 'foreign.remote_not_federation';
  static readonly LIST_UNREADABLE = 'foreign.list_unreadable';
  static readonly LOAD_FAILED = 'foreign.load_failed';
  static readonly PROVIDER_INVALID = 'foreign.provider_invalid';
  /** The remote's contract version differs from the one its list entry states. */
  static readonly CONTRACT_MISMATCH = 'foreign.contract_mismatch';
  /** A foreign hook or outlet ran outside a `ForeignHostProvider`. */
  static readonly HOST_MISSING = 'foreign.host_missing';
  static readonly STYLESHEET_UNREADABLE = 'foreign.stylesheet_unreadable';
  /** A remote application was asked to mount while it was not idle. */
  static readonly APPLICATION_BUSY = 'foreign.application_busy';
  /** A remote application was asked to unmount while it was not mounted. */
  static readonly APPLICATION_NOT_MOUNTED = 'foreign.application_not_mounted';
  /** The host rendered a remote into a container that already holds it. */
  static readonly CONTAINER_TAKEN = 'foreign.container_taken';
  /** `ForeignComponent` was read with no options: none at registration and none under its options key. */
  static readonly COMPONENT_UNCONFIGURED = 'foreign.component_unconfigured';
}
