import { ConstClass, HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

/** The HTML attributes a foreign application relies on. */
export class ForeignAttributes extends ConstClass {
  /** Carried by a remote's container; its value is the remote's name. */
  static readonly SCOPE = 'data-foreign-scope';
}

/** The names of the commands ARDOR itself defines on a host to remote channel. */
export class ForeignCommands extends ConstClass {
  /** The host asks the remote whether the user may leave it; the remote answers `IForeignLeaveAnswer`. */
  static readonly CHECK_LEAVE = 'foreign.check_leave';
}

/** The `messageCode` of an error a foreign application raises. */
export class ForeignErrorCodes extends ConstClass {
  static readonly REMOTE_UNKNOWN = 'foreign.remote_unknown';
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
  /** A frame did not connect in time, or the page is not inside a frame, or the host opened no channel for it. */
  static readonly FRAME_UNREACHABLE = 'foreign.frame_unreachable';
  /** `ForeignComponent` was read while not registered, or registered with no options. */
  static readonly COMPONENT_UNCONFIGURED = 'foreign.component_unconfigured';
}

/** The `type` of a handshake message between a host and the page in its iframe. */
export class ForeignFrameMessageTypes extends ConstClass {
  /** Frame to host: the framed page is ready, with its contract version. */
  static readonly CONNECT = 'ardor.frame.connect';
  /** Host to frame: carries the one `MessagePort` the channel runs on. */
  static readonly CONNECTED = 'ardor.frame.connected';
  /** Host to frame: the host refused the frame, with a `code` and a `message`. */
  static readonly CONNECT_ERROR = 'ardor.frame.connect_error';
}

/** The rule for the name of a remote: the host list, the scope attribute and the renamed keyframes all use it. */
export class ForeignName {
  static readonly PATTERN = /^[a-z][a-z0-9_-]*$/;

  static readonly RULE = 'a name starts with a-z and holds only a-z, 0-9, _ and -';

  static isValid(opts: { name: unknown }): boolean {
    return typeof opts.name === 'string' && ForeignName.PATTERN.test(opts.name);
  }

  static assert(opts: { name: string; scope: string }): void {
    if (ForeignName.isValid({ name: opts.name })) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.BadRequest,
      message: `[${opts.scope}] name '${opts.name}' is not valid | ${ForeignName.RULE}`,
    });
  }
}

/** The fixed names of the foreign layer: the name a remote calls its host by, and the logger scopes. */
export class ForeignScopes extends ConstClass {
  /** The `remote` of the remote's channel end: the name it calls the host by. Lower case on purpose: it is a wire value remotes see and compare, not a constant name. */
  static readonly HOST = 'host';
  /** The logger scope of `ForeignMount`. */
  static readonly MOUNT = 'ForeignMount';
  /** The logger scope of `ForeignFrame`. */
  static readonly FRAME = 'ForeignFrame';
  /** The logger scope of `ForeignOutlet`. */
  static readonly OUTLET = 'ForeignOutlet';
}
