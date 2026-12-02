import { segmentRenderer } from './segment-renderer';
import { raisedCosineEnvelope } from './raised-cosine';
import { createSeededRandom } from './seeded-random';
import {
  CR_MAX_TINNITUS_FREQUENCY_HZ,
  clampCRTinnitusFrequency,
  getCRToneFrequenciesHz,
} from '../../model/cr-neuromodulation';

/** Four tones per cycle at 1.5 cycles per second (Tass et al. 2012). */
export const CR_TONE_SECONDS = 1 / 6;
export const CR_TONES_PER_CYCLE = 4;
/** Three cycles of tones, then two silent cycles. */
export const CR_ON_CYCLES = 3;
export const CR_OFF_CYCLES = 2;
export const CR_RAMP_SECONDS = 0.02;
/**
 * Full scale, the level of the Matching Stimulus tone, so a volume that
 * matched the tinnitus loudness also sets the tones to it.
 */
export const CR_TONE_AMPLITUDE = 1;

const TWO_PI = Math.PI * 2;
const SLOTS_PER_PERIOD = CR_TONES_PER_CYCLE * (CR_ON_CYCLES + CR_OFF_CYCLES);
const ON_SLOTS = CR_TONES_PER_CYCLE * CR_ON_CYCLES;

export interface CRNeuromodulationConfiguration {
  readonly sampleRate: number;
  readonly tinnitusFrequencyHz: number;
  readonly seed: number;
}

export interface CRNeuromodulationRenderer {
  process(target: Float32Array): void;
  /** Takes effect from the next tone, so a tone never jumps mid-way. */
  setTinnitusFrequency(frequencyHz: number): void;
}

export function createCRNeuromodulationRenderer({
  sampleRate,
  seed,
  tinnitusFrequencyHz,
}: CRNeuromodulationConfiguration): CRNeuromodulationRenderer {
  const highestToneHz = getCRToneFrequenciesHz(CR_MAX_TINNITUS_FREQUENCY_HZ)[3];
  if (!Number.isFinite(sampleRate) || sampleRate <= highestToneHz * 2) {
    throw new RangeError('Invalid CR Neuromodulation sample rate');
  }

  const random = createSeededRandom(seed);
  const framesPerSlot = Math.round(sampleRate * CR_TONE_SECONDS);
  const rampSamples = Math.round(sampleRate * CR_RAMP_SECONDS);
  const order = [0, 1, 2, 3];
  const tonesFor = (hz: number) =>
    getCRToneFrequenciesHz(clampCRTinnitusFrequency(hz));
  let tonesHz = tonesFor(tinnitusFrequencyHz);
  let slot = -1;
  const renderer = segmentRenderer(framesPerSlot, () => {
    slot = (slot + 1) % SLOTS_PER_PERIOD;
    if (slot >= ON_SLOTS) return null;

    const position = slot % CR_TONES_PER_CYCLE;
    if (position === 0) {
      for (let index = order.length - 1; index > 0; index -= 1) {
        const other = Math.floor(random() * (index + 1));
        [order[index], order[other]] = [order[other], order[index]];
      }
    }
    const step = (TWO_PI * tonesHz[order[position]]) / sampleRate;
    let nextPhase = 0;
    return (target, offset, end, frame) => {
      let phase = nextPhase;
      for (; offset < end; offset++, frame++) {
        const edge = Math.min(frame, framesPerSlot - frame);
        const envelope = raisedCosineEnvelope(edge, rampSamples);
        target[offset] = CR_TONE_AMPLITUDE * envelope * Math.sin(phase);
        phase += step;
        if (phase >= TWO_PI) phase -= TWO_PI;
      }
      nextPhase = phase;
    };
  });
  return {
    ...renderer,
    setTinnitusFrequency(frequencyHz) {
      tonesHz = tonesFor(frequencyHz);
    },
  };
}
