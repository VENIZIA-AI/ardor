import { DurationMultipliers, HTTP, type IDuration } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes } from './common/constants/index.ts';

/** How long a framed page has to connect, read from the option or the default. */
export class ForeignConnectTimeout {
  /** The wait when no option is given, in milliseconds. */
  static readonly DEFAULT_MS = 30 * DurationMultipliers.SECOND;

  /** Answers milliseconds; throws when the option is zero, negative or not a duration. */
  static read(opts: { name: string; value: IDuration | undefined }): number {
    const { name, value } = opts;

    if (value === undefined) {
      return ForeignConnectTimeout.DEFAULT_MS;
    }

    const milliseconds = DurationMultipliers.toMilliseconds(value);

    if (milliseconds === null || milliseconds <= 0) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[ForeignFrame] the connect timeout of "${name}" must be longer than zero | give a duration such as { value: 30, unit: DurationUnits.SECOND }`,
      });
    }

    return milliseconds;
  }
}
