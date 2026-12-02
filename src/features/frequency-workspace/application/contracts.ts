import type { Intent } from '../intent';
import type { TherapySessionChange } from '../model/session';
import type { HearingCorrectionId } from '../model/types';
import type { SpectrumFrameMetadata } from '../playback/contracts';
import type { projectWorkspace } from './snapshot';
import type { PresetEdit } from '../model/preset';

export type WorkspacePhase = 'booting' | 'ready' | 'recovery';

export type WorkspaceErrorCode =
  | 'storage-unavailable'
  | 'revision-conflict'
  | 'user-gesture-required'
  | 'filter-unavailable'
  | 'audio-context-failed'
  | 'visualization-failed';

export interface WorkspaceNotification {
  readonly id: string;
  readonly kind: 'success' | 'warning' | 'error' | 'status';
  readonly code: string;
  readonly field: string | null;
}

export interface WorkspacePersistenceSnapshot {
  readonly status:
    | 'idle'
    | 'saving'
    | 'saved'
    | 'unavailable'
    | 'conflict'
    | 'recovery';
  readonly revision: number | null;
  readonly dirty: boolean;
  readonly errorCode: WorkspaceErrorCode | null;
}

export type { WorkspacePresetEntry } from '../model/types';

export type WorkspaceConfirmationDetails =
  | {
      readonly kind: 'am-projection';
      readonly exactFrequencyHz: number;
      readonly projectedFrequencyHz: number;
    }
  | {
      readonly kind: 'storage-conflict';
      readonly externalRevision: number;
    }
  | { readonly kind: 'reset-local-data' }
  | {
      readonly kind: 'delete-preset';
      readonly presetId: string;
      readonly presetName: string;
    }
  | {
      readonly kind: 'discard-preset-edits';
      readonly presetId: string;
      readonly action: 'load' | 'revert';
    };

export type PendingWorkspaceConfirmation = WorkspaceConfirmationDetails & {
  readonly id: string;
  readonly originRevision: number;
};

export interface WorkspaceViewState {
  readonly phase: WorkspacePhase;
  readonly previewFrequencyHz: number | null;
  readonly persistence: WorkspacePersistenceSnapshot;
  readonly pendingConfirmation: PendingWorkspaceConfirmation | null;
  readonly notifications: readonly WorkspaceNotification[];
}

export type WorkspaceSnapshot = ReturnType<typeof projectWorkspace>;
export type WorkspaceCapabilities = WorkspaceSnapshot['capabilities'];

type ConfirmationReference = {
  readonly confirmationId: string;
  readonly originRevision: number;
};

type ConfirmationKind = Exclude<
  PendingWorkspaceConfirmation['kind'],
  'storage-conflict'
>;

export type WorkspaceIntent =
  | Intent<`confirm-${ConfirmationKind}`, ConfirmationReference>
  | Intent<'preview-frequency' | 'commit-frequency', { frequencyHz: number }>
  | Exclude<
      TherapySessionChange,
      { type: 'set-frequency' | 'confirm-am-projection' }
    >
  | Intent<'preview-hearing-correction', { value: HearingCorrectionId }>
  | PresetEdit
  | Intent<
      | 'delete-preset'
      | 'undo-delete-preset'
      | 'load-preset'
      | 'revert-preset'
      | 'dismiss-notification',
      { id: string }
    >
  | Intent<
      'resolve-storage-conflict',
      ConfirmationReference & {
        resolution: 'load-external' | 'overwrite-local';
      }
    >
  | Intent<'cancel-confirmation', { confirmationId: string }>
  | Intent<
      | 'cancel-frequency-preview'
      | 'preview-matching-stimulus'
      | 'start-therapy'
      | 'pause-therapy'
      | 'continue-therapy'
      | 'stop-playback'
      | 'retry-playback'
      | 'request-reset-local-data'
      | 'download-recovery-data'
      | 'retry-persistence'
    >;

export interface FrequencyWorkspace {
  getSnapshot(): WorkspaceSnapshot;
  subscribe(listener: (snapshot: WorkspaceSnapshot) => void): () => void;
  dispatch(intent: WorkspaceIntent): void;
  readSpectrum(target: Float32Array): SpectrumFrameMetadata;
  dispose(): Promise<void>;
}
