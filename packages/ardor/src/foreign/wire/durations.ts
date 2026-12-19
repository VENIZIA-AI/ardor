import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { ForeignErrorCodes } from './common/constants/index.ts';
import type { TForeignHeartbeat } from './common/types.ts';

/** Reads the duration options of a frame, a channel and the leave check. */
export class ForeignDurations {
  /** The wait of `connectTimeout` when no option is given. */
  static readonly CONNECT: IDuration = { value: 30, unit: DurationUnits.SECOND };
  /** The time a route waits before it adds an entry to the history. */
  static readonly PUSH: IDuration = { value: 500, unit: DurationUnits.MILLISECOND };
  /** The wait for a `PONG` of a heartbeat when no option is given. */
  static readonly HEARTBEAT_INTERVAL: IDuration = { value: 30, unit: DurationUnits.SECOND };
  static readonly HEARTBEAT_TIMEOUT: IDuration = { value: 90, unit: DurationUnits.SECOND };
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

  /** Answers the heartbeat in milliseconds, or `undefined` when it is off or absent; throws on a bad `interval` or a `timeout` shorter than it. */
  static heartbeat(opts: {
    name: string;
    heartbeat: TForeignHeartbeat | undefined;
  }): { pingGap: number; silenceGap: number } | undefined {
    const { name, heartbeat } = opts;

    if (!heartbeat?.use) {
      return undefined;
    }

    const interval = ForeignDurations.read({
      name,
      option: 'the heartbeat interval',
      value: heartbeat.interval,
      fallback: ForeignDurations.HEARTBEAT_INTERVAL,
    });
    const timeout = ForeignDurations.read({
      name,
      option: 'the heartbeat timeout',
      value: heartbeat.timeout,
      fallback: ForeignDurations.HEARTBEAT_TIMEOUT,
    });

    if (timeout < interval) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[Foreign] the heartbeat timeout of "${name}" must not be shorter than its interval`,
      });
    }

    return { pingGap: interval, silenceGap: timeout };
  }

  /** Answers the milliseconds of `value`; throws `foreign.option_invalid` when it is zero, negative, not finite or above the timer limit. */
  static check(opts: {
    name: string;
    option: string;
    value: IDuration;
    isZeroAllowed?: boolean;
  }): number {
    const { name, option, value, isZeroAllowed } = opts;
    const milliseconds = ForeignDurations.usable({ value, isZeroAllowed });
    const rule = `a finite duration ${isZeroAllowed ? 'of zero or more' : 'above zero'} and at most ${ForeignDurations.MAX} milliseconds (the limit of timers)`;

    if (milliseconds === undefined) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        messageCode: ForeignErrorCodes.OPTION_INVALID,
        message: `[Foreign] ${option} of "${name}" must be ${rule}`,
      });
    }

    return milliseconds;
  }

  /** The milliseconds of `value` when a timer can use them, else `undefined`. */
  static usable(opts: { value: IDuration; isZeroAllowed?: boolean }): number | undefined {
    const milliseconds = DurationMultipliers.toMilliseconds(opts.value);

    if (
      milliseconds === null ||
      !Number.isFinite(milliseconds) ||
      milliseconds < 0 ||
      (milliseconds === 0 && !opts.isZeroAllowed) ||
      milliseconds > ForeignDurations.MAX
    ) {
      return undefined;
    }

    return milliseconds;
  }
}
