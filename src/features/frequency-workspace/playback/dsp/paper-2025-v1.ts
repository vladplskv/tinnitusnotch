import { segmentRenderer } from './segment-renderer';
import { raisedCosineEnvelope } from './raised-cosine';
import { createSeededRandom } from './seeded-random';
import type { HearingCorrectionId } from '../../model/types';

export const PAPER_2025_V1_CONTRACT = 'paper-2025-v1';

export type FrequencyBandHz = readonly [lowHz: number, highHz: number];

export interface Paper2025V1Configuration {
  readonly contractVersion: typeof PAPER_2025_V1_CONTRACT;
  readonly sampleRate: number;
  readonly activeBandHz: FrequencyBandHz;
  readonly hearingCorrection: HearingCorrectionId;
  readonly seed: number;
}

export interface Paper2025V1Renderer {
  process(target: Float32Array): void;
}

const TWO_PI = Math.PI * 2;
const SEGMENT_DURATION_SECONDS = 4;
const RAMP_DURATION_SECONDS = 1;
const FUNDAMENTAL_MIN_HZ = 96;
const FUNDAMENTAL_MAX_HZ = 256;
const HARMONIC_MIN_HZ = 1_000;
const HARMONIC_MAX_HZ = 16_000;
const TARGET_RMS = 0.01;

const MAX_BOOST_DB: Readonly<Record<HearingCorrectionId, number>> = {
  a1: 0,
  a2: 15,
  c1: 30,
  c2: 45,
};

interface Harmonic {
  readonly omega: number;
  readonly phase: number;
  readonly gain: number;
  readonly rippleOffset: number | null;
}

export function getPaper2025V1HearingGain(
  correction: HearingCorrectionId,
  frequencyHz: number,
): number {
  const boost = MAX_BOOST_DB[correction];
  if (frequencyHz <= 2_000 || boost === 0) return 1;
  const fraction = (low: number, high: number) =>
    Math.log2(frequencyHz / low) / Math.log2(high / low);
  let db = boost;
  if (frequencyHz < 2_800) db = fraction(2_000, 2_800) * (boost / 9);
  else if (frequencyHz <= 8_000)
    db = (1 / 9 + fraction(2_800, 8_000) * (7 / 9)) * boost;
  return 10 ** (db / 20);
}

export function createPaper2025V1Renderer(
  configuration: Paper2025V1Configuration,
): Paper2025V1Renderer {
  const {
    sampleRate,
    seed,
    contractVersion,
    activeBandHz: [bandLowHz, bandHighHz],
  } = configuration;
  if (
    contractVersion !== PAPER_2025_V1_CONTRACT ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= HARMONIC_MAX_HZ * 2 ||
    !Number.isFinite(bandLowHz) ||
    !Number.isFinite(bandHighHz) ||
    bandLowHz < HARMONIC_MIN_HZ ||
    bandHighHz > HARMONIC_MAX_HZ ||
    bandLowHz >= bandHighHz
  ) {
    throw new RangeError('Invalid paper-2025-v1 DSP configuration');
  }
  const random = createSeededRandom(seed);
  const frames = Math.round(sampleRate * SEGMENT_DURATION_SECONDS);
  const rampFrames = Math.round(sampleRate * RAMP_DURATION_SECONDS);
  const inverseSampleRate = 1 / sampleRate;
  const bandCenterHz = Math.sqrt(bandLowHz * bandHighHz);

  return segmentRenderer(frames, () => {
    const harmonics: Harmonic[] = [];
    const fundamentalHz =
      FUNDAMENTAL_MIN_HZ + (FUNDAMENTAL_MAX_HZ - FUNDAMENTAL_MIN_HZ) * random();
    const harmonicMin = Math.ceil(HARMONIC_MIN_HZ / fundamentalHz);
    const harmonicMax = Math.floor(HARMONIC_MAX_HZ / fundamentalHz);
    let expectedEnergy = 0;

    const modulationPhase = random() * TWO_PI;
    const ripplePhase = random() * TWO_PI;

    for (let n = harmonicMin; n <= harmonicMax; n += 1) {
      const frequencyHz = n * fundamentalHz;
      const inBand = frequencyHz >= bandLowHz && frequencyHz <= bandHighHz;
      const gain = getPaper2025V1HearingGain(
        configuration.hearingCorrection,
        frequencyHz,
      );

      harmonics.push({
        omega: TWO_PI * frequencyHz,
        phase: random() * TWO_PI,
        gain,
        rippleOffset: inBand
          ? TWO_PI * Math.log2(frequencyHz / bandCenterHz)
          : null,
      });
      expectedEnergy += (inBand ? 0.75 : 0.5) * gain * gain;
    }

    const outputScale =
      expectedEnergy > 0 ? TARGET_RMS / Math.sqrt(expectedEnergy) : 0;
    return (target, offset, end, frame) => {
      for (; offset < end; offset++, frame++) {
        const time = frame * inverseSampleRate;
        // Paper equations 2-5: ripple density varies at 0.125 Hz; temporal modulation is 1 Hz.
        const spectralRate =
          4.5 + 3 * Math.sin(ripplePhase + TWO_PI * 0.125 * time);
        const temporalTerm = TWO_PI * time;
        let value = 0;

        for (const { rippleOffset, gain, phase, omega } of harmonics) {
          const amplitude =
            rippleOffset === null
              ? 1
              : 1 +
                Math.sin(
                  temporalTerm + rippleOffset * spectralRate + modulationPhase,
                );
          value += gain * amplitude * Math.sin(phase + omega * time);
        }

        const edge = Math.min(frame, frames - 1 - frame);
        target[offset] =
          value * outputScale * raisedCosineEnvelope(edge, rampFrames);
      }
    };
  });
}
