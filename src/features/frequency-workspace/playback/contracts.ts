import type { SourceDescription } from './sources/contracts';
import type { Intent } from '../intent';
import type {
  HearingCorrectionId,
  TherapyFilterId,
  TherapySession,
  TinnitusMatch,
} from '../model/types';

export type TherapyPlaybackStatus =
  | 'stopped'
  | 'starting'
  | 'previewing'
  | 'playing'
  | 'stopping'
  | 'paused'
  | 'error';

export type TherapyPlaybackErrorCode =
  | 'user-gesture-required'
  | 'filter-unavailable'
  | 'audio-context-failed'
  | 'source-failed';

export interface TherapyPlaybackError {
  readonly code: TherapyPlaybackErrorCode;
  readonly filterId: TherapyFilterId | null;
  readonly recoverable: boolean;
  readonly cause: unknown;
}

export interface SpectrumFrameMetadata {
  readonly sampleRate: number;
  readonly fftSize: number;
  readonly minDecibels: number;
  readonly maxDecibels: number;
  readonly smoothing: number;
}

export type TherapyPlaybackSource =
  | SourceDescription
  | { readonly kind: 'none' };

export interface TherapyPlaybackSnapshot {
  readonly status: TherapyPlaybackStatus;
  readonly source: TherapyPlaybackSource;
  readonly error: TherapyPlaybackError | null;
  readonly spectrum: SpectrumFrameMetadata;
}

export type TherapyPlaybackIntent =
  | Intent<
      'preview-matching-stimulus',
      { match: TinnitusMatch; masterGain: number }
    >
  | Intent<
      'preview-hearing-correction',
      { hearingCorrection: HearingCorrectionId; masterGain: number }
    >
  | Intent<'start-therapy' | 'apply-live-session', { session: TherapySession }>
  | Intent<'pause' | 'continue' | 'stop'>
  | Intent<'retry', { filterId: TherapyFilterId | null }>;

export interface TherapyPlayback {
  getSnapshot(): TherapyPlaybackSnapshot;
  subscribe(listener: (snapshot: TherapyPlaybackSnapshot) => void): () => void;
  dispatch(intent: TherapyPlaybackIntent): void;
  readSpectrum(target: Float32Array): SpectrumFrameMetadata;
  dispose(): Promise<void>;
}
