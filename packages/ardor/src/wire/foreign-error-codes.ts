import { ConstClass } from '@venizia/ignis-helpers/common';

/** The `messageCode` of an error a foreign application raises. */
export class ForeignErrorCodes extends ConstClass {
  static readonly REMOTE_UNKNOWN = 'foreign.remote_unknown';
  static readonly REMOTE_NOT_FEDERATION = 'foreign.remote_not_federation';
  static readonly LIST_UNREADABLE = 'foreign.list_unreadable';
  static readonly LOAD_FAILED = 'foreign.load_failed';
  static readonly PROVIDER_INVALID = 'foreign.provider_invalid';
  static readonly STYLESHEET_UNREADABLE = 'foreign.stylesheet_unreadable';
}
