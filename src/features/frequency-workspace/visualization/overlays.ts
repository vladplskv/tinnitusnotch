import type { TherapyPlaybackSnapshot, TherapySession } from '../index';
import { clampCRTinnitusFrequency } from '../model/cr-neuromodulation';
import { getActiveBandStatus } from '../playback/dsp/active-band';
import { frequencyAtRatio } from './frequency-scale';

export type OverlayLine = 'solid' | 'dashed';
export type OverlayPattern = 'plain' | 'hatched';

export interface FrequencyOverlayMarker {
  readonly frequencyHz: number;
  readonly label: string;
}

export interface FrequencyOverlayBand {
  readonly fromHz: number;
  readonly toHz: number;
  readonly label: string;
  readonly line: OverlayLine;
  readonly pattern: OverlayPattern;
}

export interface FrequencyResponsePoint {
  readonly frequencyHz: number;
  readonly decibels: number;
}

export interface FrequencyResponseCurve {
  readonly label: string;
  readonly line: OverlayLine;
  readonly points: readonly FrequencyResponsePoint[];
}

export interface VisualizationDescription {
  readonly markers: readonly FrequencyOverlayMarker[];
  readonly bands: readonly FrequencyOverlayBand[];
  readonly responseCurves: readonly FrequencyResponseCurve[];
}

const MIN_RESPONSE_DECIBELS = -100;

export function whiteNoiseNotchDecibels(
  frequencyHz: number,
  centerFrequencyHz: number,
  q: number,
): number {
  if (frequencyHz <= 0 || centerFrequencyHz <= 0 || q <= 0) {
    return 0;
  }

  const ratio = frequencyHz / centerFrequencyHz;
  const numerator = Math.abs(ratio * ratio - 1);
  if (numerator === 0) {
    return MIN_RESPONSE_DECIBELS;
  }

  const denominator = Math.hypot(numerator, ratio / q);
  return Math.max(
    MIN_RESPONSE_DECIBELS,
    20 * Math.log10(numerator / denominator),
  );
}

/** The plotted CR notch stays at the nearest playable frequency, like its audio filter. */
export function sessionNotch(session: TherapySession, frequencyHz: number) {
  if (session.selectedFilterId === 'cr-neuromodulation') {
    const { notchedNoise, notchQ } =
      session.filterSettings['cr-neuromodulation'];
    return {
      enabled: notchedNoise,
      centerHz: notchedNoise
        ? clampCRTinnitusFrequency(frequencyHz)
        : frequencyHz,
      q: notchQ,
    };
  }
  return {
    enabled: session.selectedFilterId === 'white-noise',
    centerHz: frequencyHz,
    q: session.filterSettings['white-noise'].q,
  };
}

export function buildVisualizationDescription(
  session: TherapySession,
  playback: TherapyPlaybackSnapshot,
  displayedFrequencyHz = session.tinnitusMatch.frequencyHz,
): VisualizationDescription {
  const line =
    playback.source.kind === 'matching-stimulus' ? 'dashed' : 'solid';
  const markers = [
    { frequencyHz: displayedFrequencyHz, label: 'Tinnitus Frequency' },
  ];
  const bands: FrequencyOverlayBand[] = [];
  const responseCurves: FrequencyResponseCurve[] = [];
  const { enabled, centerHz, q } = sessionNotch(session, displayedFrequencyHz);
  if (enabled) {
    bands.push({
      ...notchEdges(centerHz, q),
      label: 'Calculated notch ≥ 3 dB',
      line,
      pattern: 'hatched',
    });
    responseCurves.push({
      label: 'Calculated White Noise response',
      line,
      points: buildWhiteNoiseResponse(centerHz, q),
    });
  } else if (session.selectedFilterId === 'decorrelating-am') {
    const { confirmed, bandHz } = getActiveBandStatus(session);
    if (confirmed && bandHz) {
      const [fromHz, toHz] = bandHz;
      bands.push({
        fromHz,
        toHz,
        label: 'Confirmed Active Band',
        line,
        pattern: 'plain',
      });
    }
  }
  return { markers, bands, responseCurves };
}

export function notchEdges(centerHz: number, q: number) {
  const term = Math.sqrt(1 / (q * q) + 4);
  return {
    fromHz: centerHz * ((term - 1 / q) / 2),
    toHz: centerHz * ((term + 1 / q) / 2),
  };
}

const responseFrequencies = Array.from({ length: 65 }, (_, index) =>
  frequencyAtRatio(index / 64),
);

function buildWhiteNoiseResponse(
  centerFrequencyHz: number,
  q: number,
): readonly FrequencyResponsePoint[] {
  const points = responseFrequencies.map(frequencyHz => ({
    frequencyHz,
    decibels: whiteNoiseNotchDecibels(frequencyHz, centerFrequencyHz, q),
  }));
  points.push({ frequencyHz: centerFrequencyHz, decibels: -100 });
  points.sort((left, right) => left.frequencyHz - right.frequencyHz);
  return points;
}
