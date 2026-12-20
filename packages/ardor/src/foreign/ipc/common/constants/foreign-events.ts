import { ConstClass } from '@venizia/ignis-helpers/common';

/** The events ARDOR itself acts on between a host and a framed app. */
export class ForeignEvents extends ConstClass {
  /** Frame to host: the page changed; the host writes the history. */
  static readonly ROUTE = 'foreign.route';
  /** Host to frame: the user went Back or Forward, or opened a deep link. */
  static readonly NAVIGATE = 'foreign.navigate';
  /** Frame to host: the height the page needs, in pixels. */
  static readonly RESIZE = 'foreign.resize';
  /** Frame to host: an error the page wants the host to log. */
  static readonly ERROR = 'foreign.error';
  /** Frame to host: the page listens for `NAVIGATE`; the host answers with the page the address bar shows. */
  static readonly READY = 'foreign.ready';
}
