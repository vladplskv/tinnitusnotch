import { THERAPY_FILTER_LABELS } from '../../model/types';
import type {
  HearingCorrectionId,
  TherapyFilterId,
  TherapySession,
  TinnitusMatch,
} from '../../model/types';

type Matching = Readonly<{ kind: 'matching-stimulus'; match: TinnitusMatch }>;
type Preview = Readonly<{
  kind: 'hearing-correction-preview';
  hearingCorrection: HearingCorrectionId;
}>;
type Therapy = Readonly<{
  kind: 'therapy-filter';
  filterId: TherapyFilterId;
  session: TherapySession;
}>;
export type PlaybackSourceConfiguration = Matching | Preview | Therapy;

export type SourceDescription =
  | Omit<Matching, 'match'>
  | Preview
  | Omit<Therapy, 'session'>;

export interface PlaybackSourceCapabilities {
  readonly liveFrequency: boolean;
  readonly liveMasterGain: boolean;
  readonly liveFilterSettings: boolean;
}

export interface PlaybackSourceCreateRequest {
  readonly context: AudioContext;
  readonly output: AudioNode;
  readonly configuration: PlaybackSourceConfiguration;
  readonly signal: AbortSignal;
}

export type PlaybackSourceUpdateResult =
  | { readonly kind: 'applied' }
  | { readonly kind: 'replace' };

export interface RunningPlaybackSource {
  applyLiveConfiguration(
    configuration: PlaybackSourceConfiguration,
  ): PlaybackSourceUpdateResult;
  dispose(): Promise<void>;
}

export interface PlaybackSourceFactory {
  readonly capabilities: PlaybackSourceCapabilities;
  create(request: PlaybackSourceCreateRequest): Promise<RunningPlaybackSource>;
}

export function sourceFactory(
  liveFrequency: boolean,
  create: PlaybackSourceFactory['create'],
): PlaybackSourceFactory {
  return {
    capabilities: {
      liveFrequency,
      liveMasterGain: true,
      liveFilterSettings: false,
    },
    create,
  };
}

export function bindSource<T>(
  request: PlaybackSourceCreateRequest,
  read: (config: PlaybackSourceConfiguration) => T,
) {
  const initial = read(request.configuration);
  request.signal.throwIfAborted();
  function run(
    update: (next: T) => boolean,
    release: () => void,
  ): RunningPlaybackSource {
    let disposed = false;
    return {
      applyLiveConfiguration(config) {
        return { kind: update(read(config)) ? 'applied' : 'replace' };
      },
      async dispose() {
        if (disposed) return;
        disposed = true;
        release();
      },
    };
  }
  return { initial, run };
}

export function bindFilter(
  request: PlaybackSourceCreateRequest,
  id: TherapyFilterId,
) {
  return bindSource(request, config => {
    if (config.kind !== 'therapy-filter' || config.filterId !== id)
      throw new TypeError(
        `Expected ${THERAPY_FILTER_LABELS[id]} configuration`,
      );
    return config.session;
  });
}
