import { raisedCosineEnvelope } from '../../dsp/raised-cosine';
import type { HearingCorrectionId } from '../../../model/types';
import {
  sourceFactory,
  bindSource,
  type PlaybackSourceConfiguration,
} from '../contracts';
import { TINNITUS_MATCH_FREQUENCIES_HZ } from '../../dsp/active-band';
import { getPaper2025V1HearingGain } from '../../dsp/paper-2025-v1';
import { startFilteredNoise, stopSource } from '../filtered-noise';

function preview(config: PlaybackSourceConfiguration) {
  if (config.kind === 'therapy-filter')
    throw new TypeError('Expected a Frequency Matching preview configuration');
  return config;
}

function createHearingCorrectionBuffer(
  context: AudioContext,
  correction: HearingCorrectionId,
): AudioBuffer {
  const { sampleRate } = context;
  const toneSamples = Math.round(sampleRate * 0.4);
  const rampSamples = Math.round(sampleRate * 0.02);
  const buffer = context.createBuffer(
    1,
    toneSamples * TINNITUS_MATCH_FREQUENCIES_HZ.length,
    sampleRate,
  );
  const samples = buffer.getChannelData(0);
  // Equal RMS keeps overall loudness from biasing the profile comparison.
  const gains = TINNITUS_MATCH_FREQUENCIES_HZ.map(frequencyHz =>
    getPaper2025V1HearingGain(correction, frequencyHz),
  );
  const rmsGain = Math.sqrt(
    gains.reduce((sum, gain) => sum + gain * gain, 0) / gains.length,
  );

  TINNITUS_MATCH_FREQUENCIES_HZ.forEach((frequencyHz, toneIndex) => {
    const relativeGain = gains[toneIndex] / rmsGain;
    const offset = toneIndex * toneSamples;
    for (let frame = 0; frame < toneSamples; frame += 1) {
      const edgeDistance = Math.min(frame, toneSamples - 1 - frame);
      const envelope = raisedCosineEnvelope(edgeDistance, rampSamples);
      samples[offset + frame] =
        0.05 *
        relativeGain *
        envelope *
        Math.sin((Math.PI * 2 * frequencyHz * frame) / sampleRate);
    }
  });

  return buffer;
}

export const matchingStimulusSourceFactory = sourceFactory(
  true,
  async request => {
    const { initial, run } = bindSource(request, preview);
    const { context, output } = request;
    if (initial.kind === 'hearing-correction-preview') {
      const source = context.createBufferSource();
      source.buffer = createHearingCorrectionBuffer(
        context,
        initial.hearingCorrection,
      );
      source.loop = true;
      source.connect(output);
      source.start();
      return run(
        () => false,
        () => stopSource(source),
      );
    }

    const { type, frequencyHz } = initial.match;
    function startTone() {
      const oscillator = context.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequencyHz;
      oscillator.connect(output);
      oscillator.start();
      return { filter: oscillator, stop: () => stopSource(oscillator) };
    }
    const { filter, stop } =
      type === 'tone'
        ? startTone()
        : startFilteredNoise(request, 'bandpass', frequencyHz, 4);
    return run(next => {
      if (
        next.kind !== 'matching-stimulus' ||
        next.match.type !== initial.match.type
      )
        return false;
      filter.frequency.setTargetAtTime(
        next.match.frequencyHz,
        context.currentTime,
        0.01,
      );
      return true;
    }, stop);
  },
);
