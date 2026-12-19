import { ConstClass, DurationMultipliers } from '@venizia/ignis-helpers/common';

/** The `invoke` timeout of a channel that is given none, in milliseconds. */
export class IPCTimeouts extends ConstClass {
  static readonly DEFAULT_MS = 10 * DurationMultipliers.SECOND;
  /** How long a framed page has to connect, in milliseconds. */
  static readonly CONNECT_MS = 30 * DurationMultipliers.SECOND;
}
