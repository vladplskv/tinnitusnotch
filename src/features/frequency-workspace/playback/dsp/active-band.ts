import { AM_MATCH_FREQUENCIES_HZ as TINNITUS_MATCH_FREQUENCIES_HZ } from '../../model/am-frequencies';
import { getNearestAMProjectionHz } from '../../model/session';
import type { TherapySession, TinnitusMatch } from '../../model/types';

import type { FrequencyBandHz } from './paper-2025-v1';

export { TINNITUS_MATCH_FREQUENCIES_HZ };

// The five interior groups may fall back to the preceding band at their
// first projection. Keep the band objects shared for the display's fallback indicator.
const groups: readonly [firstHz: number, band: FrequencyBandHz][] = [
  [1_000, [1_000, 2_000]],
  [1_700, [1_400, 2_800]],
  [2_400, [2_000, 4_000]],
  [3_400, [2_800, 5_700]],
  [4_800, [4_000, 8_000]],
  [6_700, [5_700, 11_000]],
  [11_000, [8_000, 16_000]],
];
const projections = Object.fromEntries(
  TINNITUS_MATCH_FREQUENCIES_HZ.map(hz => {
    const i = groups.findLastIndex(([first]) => first <= hz);
    const [first, primary] = groups[i];
    const fallback =
      hz === first && i > 0 && i < groups.length - 1 ? groups[i - 1][1] : null;
    return [hz, { primary, fallback }] as const;
  }),
);

export type ActiveBandResolution =
  | { readonly kind: 'resolved'; readonly bandHz: FrequencyBandHz }
  | {
      readonly kind: 'unavailable';
      readonly reason:
        | 'audibility-incomplete'
        | 'projection-unsupported'
        | 'fallback-unavailable'
        | 'fallback-inaudible';
    };

export function resolvePaper2025V1ActiveBand(
  match: TinnitusMatch,
  confirmedProjectionHz: number,
): ActiveBandResolution {
  const observations = match.audibilityByFrequencyHz;
  if (
    TINNITUS_MATCH_FREQUENCIES_HZ.some(
      hz => observations[hz] === 'unknown' || observations[hz] === undefined,
    )
  ) {
    return { kind: 'unavailable', reason: 'audibility-incomplete' };
  }

  const preference = projections[confirmedProjectionHz];
  if (!preference)
    return { kind: 'unavailable', reason: 'projection-unsupported' };
  const audible = ([low, high]: FrequencyBandHz) =>
    !TINNITUS_MATCH_FREQUENCIES_HZ.some(
      hz => hz >= low && hz <= high && observations[hz] === 'inaudible',
    );

  const { primary, fallback } = preference;
  if (audible(primary)) return { kind: 'resolved', bandHz: primary };
  if (!fallback) return { kind: 'unavailable', reason: 'fallback-unavailable' };
  return audible(fallback)
    ? { kind: 'resolved', bandHz: fallback }
    : { kind: 'unavailable', reason: 'fallback-inaudible' };
}

export type ActiveBandStatus = ReturnType<typeof getActiveBandStatus>;

export function getActiveBandStatus(session: TherapySession) {
  const match = session.tinnitusMatch;
  const projectionHz = getNearestAMProjectionHz(match.frequencyHz);
  const confirmedProjectionHz =
    session.filterSettings['decorrelating-am'].confirmedProjectionHz;
  const confirmed = confirmedProjectionHz === projectionHz;
  const primaryBandHz = projections[projectionHz]?.primary ?? null;
  const resolution = confirmed
    ? resolvePaper2025V1ActiveBand(match, projectionHz)
    : null;
  const blocked =
    resolution?.kind === 'unavailable' &&
    resolution.reason !== 'audibility-incomplete';
  const resolved = resolution?.kind === 'resolved' ? resolution.bandHz : null;

  return {
    projectionHz,
    confirmedProjectionHz,
    confirmed,
    primaryBandHz,
    bandHz: blocked ? null : (resolved ?? primaryBandHz),
    fallback: !!resolved && !!primaryBandHz && resolved !== primaryBandHz,
    blocked,
  } as const;
}
