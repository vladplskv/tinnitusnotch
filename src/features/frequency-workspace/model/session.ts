import type { Intent } from '../intent';
import type {
  Audibility,
  HearingCorrectionId,
  TherapyFilterId,
  TherapySession,
  TinnitusType,
} from './types';
import { isCRTinnitusFrequency } from './cr-neuromodulation';
import { AM_MATCH_FREQUENCIES_HZ } from './am-frequencies';
import {
  crNoiseRange,
  frequencyRange,
  gainRange,
  isAMMatchFrequency,
  notchQRange,
} from './session-fields';
export { AM_MATCH_FREQUENCIES_HZ };
export {
  MIN_TINNITUS_FREQUENCY_HZ,
  MAX_TINNITUS_FREQUENCY_HZ,
  MIN_WHITE_NOISE_Q,
  MAX_WHITE_NOISE_Q,
} from './session-fields';

export type TherapySessionReadinessIssue =
  | 'invalid-frequency'
  | 'invalid-master-gain'
  | 'invalid-white-noise-q'
  | 'cr-frequency-out-of-range'
  | 'invalid-cr-noise'
  | 'am-projection-unconfirmed'
  | 'am-observations-incomplete'
  | 'hearing-correction-unconfirmed';

export interface TherapySessionReadiness {
  readonly ready: boolean;
  readonly issues: readonly TherapySessionReadinessIssue[];
}

export type TherapySessionChange =
  | Intent<'set-frequency', { frequencyHz: number }>
  | Intent<'set-tinnitus-type', { value: TinnitusType }>
  | Intent<'set-audibility', { frequencyHz: number; value: Audibility }>
  | Intent<
      | 'set-master-gain'
      | 'set-white-noise-q'
      | 'set-cr-noise-level'
      | 'set-cr-notch-q',
      { value: number }
    >
  | Intent<'select-filter', { filterId: TherapyFilterId }>
  | Intent<'set-cr-notched-noise', { value: boolean }>
  | Intent<'set-hearing-correction', { value: HearingCorrectionId }>
  | Intent<'confirm-am-projection'>;

export function createDefaultTherapySession(): TherapySession {
  return {
    tinnitusMatch: {
      frequencyHz: 3000,
      type: 'tone',
      audibilityByFrequencyHz: Object.fromEntries(
        AM_MATCH_FREQUENCIES_HZ.map(hz => [hz, 'unknown']),
      ),
    },
    masterGain: 0.1,
    selectedFilterId: 'white-noise',
    filterSettings: {
      'white-noise': { q: 1 },
      'decorrelating-am': {
        hearingCorrection: null,
        confirmedProjectionHz: null,
      },
      'cr-neuromodulation': { notchedNoise: false, noiseLevel: 0.3, notchQ: 1 },
    },
  };
}

export function getNearestAMProjectionHz(frequencyHz: number): number {
  frequencyRange.check(frequencyHz, 'Tinnitus Frequency');

  let nearest: number = AM_MATCH_FREQUENCIES_HZ[0];
  // At a midpoint the lower control frequency wins.
  for (const hz of AM_MATCH_FREQUENCIES_HZ) {
    if (frequencyHz <= (nearest + hz) / 2) break;
    nearest = hz;
  }
  return nearest;
}

export function isValidCRNoise(noiseLevel: unknown, notchQ: unknown): boolean {
  return crNoiseRange.accepts(noiseLevel) && notchQRange.accepts(notchQ);
}

export function applySessionChange(
  session: TherapySession,
  change: TherapySessionChange,
): TherapySession {
  const match = session.tinnitusMatch;
  const settings = session.filterSettings;
  const withMatch = (changes: Partial<typeof match>) => ({
    ...session,
    tinnitusMatch: { ...match, ...changes },
  });
  const updateFilter = <Id extends 'cr-neuromodulation' | 'decorrelating-am'>(
    id: Id,
    patch: Partial<(typeof settings)[Id]>,
  ) => ({
    ...session,
    filterSettings: { ...settings, [id]: { ...settings[id], ...patch } },
  });
  switch (change.type) {
    case 'set-frequency':
      return withMatch({
        frequencyHz: frequencyRange.check(
          change.frequencyHz,
          'Tinnitus Frequency',
        ),
      });
    case 'set-tinnitus-type':
      return withMatch({ type: change.value });
    case 'set-audibility': {
      if (!isAMMatchFrequency(change.frequencyHz)) {
        throw new RangeError(
          'Audibility can only be recorded at an AM match frequency',
        );
      }
      return withMatch({
        audibilityByFrequencyHz: {
          ...match.audibilityByFrequencyHz,
          [change.frequencyHz]: change.value,
        },
      });
    }
    case 'set-master-gain':
      return {
        ...session,
        masterGain: gainRange.check(change.value, 'Master gain'),
      };
    case 'select-filter':
      return { ...session, selectedFilterId: change.filterId };
    case 'set-white-noise-q': {
      const q = notchQRange.check(change.value, 'White Noise Q');
      return {
        ...session,
        filterSettings: { ...settings, 'white-noise': { q } },
      };
    }
    case 'set-cr-notched-noise':
      return updateFilter('cr-neuromodulation', {
        notchedNoise: change.value,
      });
    case 'set-cr-noise-level':
      return updateFilter('cr-neuromodulation', {
        noiseLevel: crNoiseRange.check(change.value, 'CR noise level'),
      });
    case 'set-cr-notch-q':
      return updateFilter('cr-neuromodulation', {
        notchQ: notchQRange.check(change.value, 'CR notch Q'),
      });
    case 'set-hearing-correction':
      return updateFilter('decorrelating-am', {
        hearingCorrection: change.value,
      });
    case 'confirm-am-projection':
      return updateFilter('decorrelating-am', {
        confirmedProjectionHz: getNearestAMProjectionHz(match.frequencyHz),
      });
  }
}

export function getTherapySessionReadiness(
  session: TherapySession,
): TherapySessionReadiness {
  const issues: TherapySessionReadinessIssue[] = [];

  const { tinnitusMatch: match, filterSettings, selectedFilterId } = session;
  const { frequencyHz } = match;
  const check = (valid: boolean, issue: TherapySessionReadinessIssue) => {
    if (!valid) issues.push(issue);
  };
  const frequencyIsValid = frequencyRange.accepts(frequencyHz);
  check(frequencyIsValid, 'invalid-frequency');
  check(gainRange.accepts(session.masterGain), 'invalid-master-gain');
  if (selectedFilterId === 'white-noise') {
    check(
      notchQRange.accepts(filterSettings[selectedFilterId].q),
      'invalid-white-noise-q',
    );
  } else if (selectedFilterId === 'cr-neuromodulation') {
    const { noiseLevel, notchQ } = filterSettings[selectedFilterId];
    check(isCRTinnitusFrequency(frequencyHz), 'cr-frequency-out-of-range');
    check(isValidCRNoise(noiseLevel, notchQ), 'invalid-cr-noise');
  } else {
    const am = filterSettings['decorrelating-am'];
    check(
      frequencyIsValid &&
        am.confirmedProjectionHz === getNearestAMProjectionHz(frequencyHz),
      'am-projection-unconfirmed',
    );
    if (selectedFilterId === 'decorrelating-am') {
      check(
        AM_MATCH_FREQUENCIES_HZ.every(hz => {
          const heard = match.audibilityByFrequencyHz[hz];
          return heard === 'audible' || heard === 'inaudible';
        }),
        'am-observations-incomplete',
      );
      check(am.hearingCorrection !== null, 'hearing-correction-unconfirmed');
    }
  }
  return { ready: issues.length === 0, issues };
}
