import { findAvailablePreset, isSessionDirtyForPreset } from '../model/preset';
import { getTherapySessionReadiness } from '../model/session';
import { THERAPY_FILTER_IDS, THERAPY_FILTER_LABELS } from '../model/types';
import {
  toWorkspacePresetEntries,
  type WorkspaceDocument,
} from '../persistence/workspace-document';
import type { TherapyPlaybackSnapshot } from '../playback/contracts';
import { SPECTRUM_METADATA } from '../playback/therapy-playback';
import type { WorkspaceViewState } from './contracts';
import type {
  TherapyFilterDescription,
  WorkspacePresetEntry,
} from '../model/types';

export function canWrite(status: WorkspaceViewState['persistence']['status']) {
  return status === 'saving' || status === 'saved' || status === 'idle';
}

export function dirtyPresetId({
  loadedPresetId,
  presetEntries,
  session,
}: WorkspaceDocument) {
  const loaded =
    loadedPresetId && findAvailablePreset(presetEntries, loadedPresetId);
  return loaded && isSessionDirtyForPreset(session, loaded) ? loaded.id : null;
}

export function projectWorkspace(
  state: WorkspaceViewState,
  doc: WorkspaceDocument | null,
  playback: TherapyPlaybackSnapshot,
) {
  const session = doc?.session ?? null;
  const { status, error } = playback;
  const failed = error?.code === 'filter-unavailable' ? error.filterId : null;
  const filters: readonly TherapyFilterDescription[] = !session
    ? []
    : THERAPY_FILTER_IDS.map(id => ({
        id,
        label: THERAPY_FILTER_LABELS[id],
        experimental: id !== 'white-noise',
        ready: id !== failed,
        unavailableReason:
          id !== failed
            ? null
            : id === 'white-noise'
              ? 'Источник White Noise недоступен до повторного запуска.'
              : 'AudioWorklet недоступен до явного Retry.',
      }));
  const selectedFilter =
    filters.find(f => f.id === session?.selectedFilterId) ?? null;
  const canEdit = state.phase === 'ready' && session !== null;
  const ready = canEdit && getTherapySessionReadiness(session).ready;
  const canLoadPreset = canEdit && canWrite(state.persistence.status);
  const canPause = status === 'playing';
  const canContinue = status === 'paused';
  const active = canPause || canContinue || status === 'starting';
  const presets: readonly WorkspacePresetEntry[] = doc
    ? toWorkspacePresetEntries(doc)
    : [];
  return {
    phase: state.phase,
    session,
    previewFrequencyHz: state.previewFrequencyHz,
    filters,
    selectedFilter,
    presets,
    loadedPresetId: doc?.loadedPresetId ?? null,
    dirtyPresetId: doc ? dirtyPresetId(doc) : null,
    playback,
    persistence: state.persistence,
    pendingConfirmation: state.pendingConfirmation,
    capabilities: {
      canEdit,
      canPreviewMatchingStimulus: canEdit,
      canPreviewHearingCorrection:
        canEdit && session.selectedFilterId === 'decorrelating-am',
      canStart:
        ready &&
        selectedFilter?.ready === true &&
        !active &&
        status !== 'stopping',
      canPause,
      canContinue,
      canStop: active || status === 'previewing',
      canSavePreset: ready && canLoadPreset,
      canLoadPreset,
    },
    notifications: state.notifications,
  } as const;
}

function freezeInitial<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeInitial);
    Object.freeze(value);
  }
  return value;
}

export const INITIAL_STATE: WorkspaceViewState = {
  phase: 'booting',
  persistence: {
    status: 'idle',
    revision: null,
    dirty: false,
    errorCode: null,
  },
  pendingConfirmation: null,
  previewFrequencyHz: null,
  notifications: [],
};
export const BOOTING = freezeInitial(
  projectWorkspace(INITIAL_STATE, null, {
    status: 'stopped',
    source: { kind: 'none' },
    error: null,
    spectrum: SPECTRUM_METADATA,
  }),
);
