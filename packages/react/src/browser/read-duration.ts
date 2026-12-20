import {
  DurationMultipliers,
  DurationUnits,
  type IDuration,
  type TNullable,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

/**
 * The milliseconds of a hook's duration option. No value, or `null`, gives `fallback`. A value that
 * `DurationMultipliers.toMilliseconds` cannot read (a bare number, an unknown unit, a value that is not finite)
 * throws and names the option. Zero and negative values are read as they are.
 */
export const readDuration = (opts: {
  name: string;
  duration: TNullable<IDuration>;
  fallback: number;
}): number => {
  const { name, duration, fallback } = opts;

  if (duration === undefined || duration === null) {
    return fallback;
  }

  const milliseconds = DurationMultipliers.toMilliseconds(duration);

  if (milliseconds === null) {
    throw getError({
      message: `[${name}] must be { value: a finite number, unit: one of ${DurationUnits.values().join(', ')} } | value: ${JSON.stringify(duration)}`,
    });
  }

  return milliseconds;
};
