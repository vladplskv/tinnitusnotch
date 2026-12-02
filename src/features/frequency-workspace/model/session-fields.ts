import { AM_MATCH_FREQUENCIES_HZ } from './am-frequencies';
import { MAX_CR_NOISE_LEVEL, MIN_CR_NOISE_LEVEL } from './cr-neuromodulation';
import {
  HEARING_CORRECTIONS,
  type TherapyFilterId,
  type TherapyFilterSettings,
} from './types';

export const MIN_TINNITUS_FREQUENCY_HZ = 1;
export const MAX_TINNITUS_FREQUENCY_HZ = 22_000;
export const MIN_WHITE_NOISE_Q = 0.1;
export const MAX_WHITE_NOISE_Q = 5;

function numberRange(min: number, max: number, unit = '') {
  const accepts = (value: unknown): value is number =>
    typeof value === 'number' && value >= min && value <= max;
  return {
    accepts,
    check(value: number, field: string) {
      if (!accepts(value))
        throw new RangeError(
          `${field} must be between ${min} and ${max}${unit}`,
        );
      return value;
    },
  };
}

export const frequencyRange = numberRange(
  MIN_TINNITUS_FREQUENCY_HZ,
  MAX_TINNITUS_FREQUENCY_HZ,
  ' Hz',
);
export const gainRange = numberRange(0, 1);
export const notchQRange = numberRange(MIN_WHITE_NOISE_Q, MAX_WHITE_NOISE_Q);
export const crNoiseRange = numberRange(MIN_CR_NOISE_LEVEL, MAX_CR_NOISE_LEVEL);
export function oneOf<const T>(allowed: readonly T[]) {
  return (value: unknown): value is T => allowed.some(item => item === value);
}
export const isAMMatchFrequency = oneOf(AM_MATCH_FREQUENCIES_HZ);

export type FieldChecks<T> = {
  readonly [K in keyof T]: (value: unknown) => value is T[K];
};

export const filterFields: {
  readonly [Id in TherapyFilterId]: FieldChecks<TherapyFilterSettings[Id]>;
} = {
  'white-noise': { q: notchQRange.accepts },
  'decorrelating-am': {
    hearingCorrection: oneOf(HEARING_CORRECTIONS),
    confirmedProjectionHz: isAMMatchFrequency,
  },
  'cr-neuromodulation': {
    notchedNoise: (value): value is boolean => typeof value === 'boolean',
    noiseLevel: crNoiseRange.accepts,
    notchQ: notchQRange.accepts,
  },
};
