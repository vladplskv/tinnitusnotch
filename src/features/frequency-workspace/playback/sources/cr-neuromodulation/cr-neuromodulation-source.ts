import type { CRNeuromodulationSettings } from '../../../model/types';
import { closeWorklet, createWorkletLoader } from '../worklet-source';
import workletUrl from '../../worklets/cr-neuromodulation-processor.worklet.ts?worker&url';
import { clampCRTinnitusFrequency } from '../../../model/cr-neuromodulation';
import { startFilteredNoise } from '../filtered-noise';
import { sourceFactory, bindFilter } from '../contracts';

const id = 'cr-neuromodulation';
const loadWorklet = createWorkletLoader(workletUrl, id, 'CR Neuromodulation');

/* The notched noise is always running; switching it off only mutes it. */
function noiseGain(settings: CRNeuromodulationSettings): number {
  return settings.notchedNoise ? settings.noiseLevel : 0;
}

export const crNeuromodulationSourceFactory = sourceFactory(
  true,
  async request => {
    const { initial, run } = bindFilter(request, id);
    const hz = initial.tinnitusMatch.frequencyHz;
    const node = await loadWorklet(request, { tinnitusFrequencyHz: hz });
    const { context } = request;
    const settings = initial.filterSettings[id];
    const { stop, filter, level } = startFilteredNoise(
      request,
      'notch',
      clampCRTinnitusFrequency(initial.tinnitusMatch.frequencyHz),
      settings.notchQ,
      noiseGain(settings),
    );
    return run(
      session => {
        const frequencyHz = session.tinnitusMatch.frequencyHz;
        node.port.postMessage({ type: 'set-tinnitus-frequency', frequencyHz });
        const now = context.currentTime;
        const next = session.filterSettings[id];
        filter.frequency.setTargetAtTime(
          clampCRTinnitusFrequency(frequencyHz),
          now,
          0.01,
        );
        filter.Q.setTargetAtTime(next.notchQ, now, 0.01);
        level?.gain.setTargetAtTime(noiseGain(next), now, 0.02);
        return true;
      },
      () => {
        closeWorklet(node);
        stop();
      },
    );
  },
);
