import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes } from './common/constants/index.ts';

/** Reads the duration options of a frame. */
export class ForeignDurations {
  /** The wait of `connectTimeout` when no option is given. */
  static readonly CONNECT: IDuration = { value: 30, unit: DurationUnits.SECOND };
  /** The time a route waits before it adds an entry to the history. */
  static readonly PUSH: IDuration = { value: 500, unit: DurationUnits.MILLISECOND };

  /** Answers milliseconds, the fallback's when `value` is absent; throws when it is zero, negative or not a duration. */
  static read(opts: {
    name: string;
    option: string;
    value: IDuration | undefined;
    fallback: IDuration;
    /** True lets a duration of zero through. */
    isZeroAllowed?: boolean;
  }): number {
    const { name, option, value, fallback, isZeroAllowed } = opts;

    const milliseconds = DurationMultipliers.toMilliseconds(value ?? fallback);

    if (
      milliseconds === null ||
      !Number.isFinite(milliseconds) ||
      milliseconds < 0 ||
      (milliseconds === 0 && !isZeroAllowed)
    ) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[ForeignFrame] ${option} of "${name}" must be a finite duration ${isZeroAllowed ? 'of zero or more' : 'above zero'} | give a duration such as { value: 30, unit: DurationUnits.SECOND }`,
      });
    }

    return milliseconds;
  }
}
