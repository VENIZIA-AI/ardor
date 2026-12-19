import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

/** Permissions a framed page can be given beyond the base (scripts, forms and its own origin). */
export class ForeignFrameSandboxes extends ConstClass {
  static readonly POPUPS = 'allow-popups';
  /** A tab the frame opens (a login or a payment page) is not sandboxed. Needs `POPUPS`. */
  static readonly POPUPS_TO_ESCAPE_SANDBOX = 'allow-popups-to-escape-sandbox';
  static readonly DOWNLOADS = 'allow-downloads';
  static readonly MODALS = 'allow-modals';
}

/** One of the frame sandbox permissions. */
export type TForeignFrameSandbox = TConstValue<typeof ForeignFrameSandboxes>;
