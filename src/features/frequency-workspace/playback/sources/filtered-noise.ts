import type { PlaybackSourceCreateRequest } from './contracts';

function createNoiseBuffer(context: AudioContext) {
  const length = Math.max(1, Math.round(context.sampleRate));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const samples = buffer.getChannelData(0);

  const randomValues = new Uint32Array(length);
  for (let offset = 0; offset < randomValues.length; offset += 16_384) {
    crypto.getRandomValues(randomValues.subarray(offset, offset + 16_384));
  }
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = randomValues[index] / 2_147_483_648 - 1;
  }

  return buffer;
}

export function startFilteredNoise(
  { context, output }: PlaybackSourceCreateRequest,
  type: 'notch' | 'bandpass',
  frequencyHz: number,
  q: number,
  gain?: number,
) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const level = gain === undefined ? null : context.createGain();
  source.buffer = createNoiseBuffer(context);
  source.loop = true;
  filter.type = type;
  filter.frequency.value = frequencyHz;
  filter.Q.value = q;
  if (level && gain !== undefined) level.gain.value = gain;
  source.connect(filter);
  filter.connect(level ?? output);
  level?.connect(output);
  source.start();
  return { filter, level, stop: () => stopSource(source, filter, level) };
}

export function stopSource(
  source: AudioScheduledSourceNode,
  ...nodes: (AudioNode | null)[]
) {
  source.stop();
  source.disconnect();
  for (const node of nodes) node?.disconnect();
}
