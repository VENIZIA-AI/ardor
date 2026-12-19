import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes } from './common/constants/index.ts';

/** Reads the duration options of a frame, a channel and the leave check. */
export class ForeignDurations {
  /** The wait of `connectTimeout` when no option is given. */
  static readonly CONNECT: IDuration = { value: 30, unit: DurationUnits.SECOND };
  /** The time a route waits before it adds an entry to the history. */
  static readonly PUSH: IDuration = { value: 500, unit: DurationUnits.MILLISECOND };
  /** The longest delay a platform timer takes; a longer one fires at once. */
  static readonly MAX = 2_147_483_647;

  /** Answers milliseconds, the fallback's when `value` is absent; throws when it is not a usable duration. */
  static read(opts: {
    name: string;
    option: string;
    value: IDuration | undefined;
    fallback: IDuration;
    /** True lets a duration of zero through. */
    isZeroAllowed?: boolean;
  }): number {
    const { fallback, ...rest } = opts;

    return ForeignDurations.check({ ...rest, value: opts.value ?? fallback });
  }

  /** Answers the milliseconds of `value`; throws `foreign.option_invalid` when it is zero, negative, not finite or above the timer limit. */
  static check(opts: {
    name: string;
    option: string;
    value: IDuration;
    isZeroAllowed?: boolean;
  }): number {
    const { name, option, value, isZeroAllowed } = opts;
    const milliseconds = DurationMultipliers.toMilliseconds(value);
    const rule = `a finite duration ${isZeroAllowed ? 'of zero or more' : 'above zero'} and at most ${ForeignDurations.MAX} milliseconds (the limit of timers)`;

    if (
      milliseconds === null ||
      !Number.isFinite(milliseconds) ||
      milliseconds < 0 ||
      (milliseconds === 0 && !isZeroAllowed) ||
      milliseconds > ForeignDurations.MAX
    ) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[Foreign] ${option} of "${name}" must be ${rule}`,
      });
    }

    return milliseconds;
  }
}
