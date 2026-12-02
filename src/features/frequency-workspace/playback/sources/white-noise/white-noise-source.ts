import { sourceFactory, bindFilter } from '../contracts';
import { startFilteredNoise } from '../filtered-noise';

const id = 'white-noise';

export const whiteNoiseSourceFactory = sourceFactory(true, async request => {
  const { initial, run } = bindFilter(request, id);
  const { context } = request;
  const { q } = initial.filterSettings[id];
  const { stop, filter } = startFilteredNoise(
    request,
    'notch',
    initial.tinnitusMatch.frequencyHz,
    q,
  );
  return run(next => {
    if (next.filterSettings[id].q !== initial.filterSettings[id].q)
      return false;
    filter.frequency.setTargetAtTime(
      next.tinnitusMatch.frequencyHz,
      context.currentTime,
      0.01,
    );
    return true;
  }, stop);
});
