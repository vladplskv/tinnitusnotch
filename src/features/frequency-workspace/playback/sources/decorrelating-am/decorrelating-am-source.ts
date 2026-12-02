import type { TherapySession } from '../../../model/types';
import { closeWorklet, createWorkletLoader } from '../worklet-source';
import workletUrl from '../../worklets/decorrelating-am-processor.worklet.ts?worker&url';
import { resolvePaper2025V1ActiveBand } from '../../dsp/active-band';
import { PAPER_2025_V1_CONTRACT } from '../../dsp/paper-2025-v1';
import { sourceFactory, bindFilter } from '../contracts';

const id = 'decorrelating-am';
const loadWorklet = createWorkletLoader(
  workletUrl,
  'decorrelating-am-paper-2025-v1',
  'De-correlating AM',
);

function getResolvedConfiguration(session: TherapySession) {
  const { confirmedProjectionHz, hearingCorrection } =
    session.filterSettings[id];
  if (confirmedProjectionHz === null || hearingCorrection === null) {
    throw new TypeError('De-correlating AM is not fully configured');
  }

  const resolution = resolvePaper2025V1ActiveBand(
    session.tinnitusMatch,
    confirmedProjectionHz,
  );
  if (resolution.kind === 'unavailable') {
    throw new TypeError(`De-correlating AM unavailable: ${resolution.reason}`);
  }

  return {
    activeBandHz: resolution.bandHz,
    hearingCorrection,
  };
}

export const decorrelatingAMSourceFactory = sourceFactory(
  false,
  async request => {
    const { initial, run } = bindFilter(request, id);
    const resolved = getResolvedConfiguration(initial);
    const node = await loadWorklet(request, {
      contractVersion: PAPER_2025_V1_CONTRACT,
      ...resolved,
    });
    return run(
      session => {
        const { activeBandHz, hearingCorrection } =
          getResolvedConfiguration(session);
        return (
          hearingCorrection === resolved.hearingCorrection &&
          activeBandHz[0] === resolved.activeBandHz[0] &&
          activeBandHz[1] === resolved.activeBandHz[1]
        );
      },
      () => closeWorklet(node),
    );
  },
);
