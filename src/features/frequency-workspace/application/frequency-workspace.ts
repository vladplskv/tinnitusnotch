import {
  BOOTING,
  INITIAL_STATE,
  canWrite,
  dirtyPresetId,
  projectWorkspace,
} from './snapshot';
import {
  applyTherapyPreset,
  findAvailablePreset,
  presetMetadata,
} from '../model/preset';
import {
  applySessionChange,
  getNearestAMProjectionHz,
  getTherapySessionReadiness,
  type TherapySessionChange,
} from '../model/session';
import type { TherapySession } from '../model/types';
import { createBrowserWorkspaceDocumentStore } from '../persistence/browser-workspace-document-store';
import {
  createInitialWorkspaceDocument,
  decodeWorkspaceDocument,
  encodeWorkspaceDocument,
  editDocumentPreset,
  removeWorkspaceDocumentPreset,
  restoreWorkspaceDocumentPreset,
  updateWorkspaceDocument,
  type WorkspaceDocument,
  type WorkspaceDocumentPreset,
} from '../persistence/workspace-document';
import { readWorkspaceRevision } from '../persistence/workspace-document-revision';
import type { WorkspaceDocumentStore } from '../persistence/workspace-document-store';
import type { TherapyPlayback } from '../playback/contracts';
import { createTherapyPlayback } from '../playback/therapy-playback';
import type {
  FrequencyWorkspace,
  WorkspaceConfirmationDetails,
  WorkspaceIntent,
  WorkspaceNotification,
  WorkspaceSnapshot,
} from './contracts';

interface PageLifecycle {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

export interface FrequencyWorkspaceDependencies {
  readonly store?: WorkspaceDocumentStore;
  readonly playback?: TherapyPlayback;
  readonly now?: () => number;
  readonly createId?: () => string;
  readonly debounceMs?: number;
  readonly downloadRecoveryData?: (rawValue: string) => void;
  readonly pageLifecycle?: PageLifecycle | null;
}

function defaultId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function downloadRawValue(rawValue: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([rawValue], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `tinnitusnotch-recovery-${new Date()
    .toISOString()
    .slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function deadline(action: () => void, delay: number) {
  let id: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => clearTimeout(id);
  return {
    cancel,
    restart() {
      cancel();
      id = setTimeout(() => {
        id = undefined;
        action();
      }, delay);
    },
  };
}

export function createFrequencyWorkspace(
  overrides: FrequencyWorkspaceDependencies = {},
): FrequencyWorkspace {
  const store = overrides.store ?? createBrowserWorkspaceDocumentStore();
  const playback = overrides.playback ?? createTherapyPlayback();
  const now = overrides.now ?? Date.now;
  const createId = overrides.createId ?? defaultId;
  const debounceMs = overrides.debounceMs ?? 250;
  const downloadRecoveryData =
    overrides.downloadRecoveryData ?? downloadRawValue;
  const pageLifecycle =
    overrides.pageLifecycle ?? (typeof window === 'undefined' ? null : window);
  const listeners = new Set<(snapshot: WorkspaceSnapshot) => void>();

  let snapshot = BOOTING;
  const state = {
    ...INITIAL_STATE,
    notifications: [...INITIAL_STATE.notifications],
  };
  let documentState = createInitialWorkspaceDocument();
  let recoveryRawValue: string | null = null;
  let recoveryExpectedRevision: number | null | undefined = null;
  let externalRawValue: string | null | undefined;
  let resumeConfirmation: (() => void) | undefined;
  let deletedPreset: WorkspaceDocumentPreset | null = null;
  const undoDeadline = deadline(() => {
    deletedPreset = null;
  }, 10_000);
  const saveDeadline = deadline(flushPersistence, debounceMs);
  let unsubscribeStore: () => void = () => undefined;
  let disposed = false;
  let applicationRevision = 0;

  function setPersistence(
    status: 'saving' | 'saved' | 'unavailable' | 'conflict' | 'recovery',
    revision: number | null = state.persistence.revision,
    dirty = status !== 'saved',
  ) {
    state.persistence = {
      status,
      revision,
      dirty,
      errorCode:
        status === 'conflict' || (status === 'recovery' && dirty)
          ? 'revision-conflict'
          : status === 'unavailable' || status === 'recovery'
            ? 'storage-unavailable'
            : null,
    };
  }

  function notify(
    kind: WorkspaceNotification['kind'],
    code: string,
    field: string | null = null,
  ) {
    state.notifications = [
      ...state.notifications.slice(-4),
      { id: createId(), kind, code, field },
    ];
  }

  function publish() {
    if (disposed) return;
    snapshot = projectWorkspace(
      state,
      state.phase === 'booting' ? null : documentState,
      playback.getSnapshot(),
    );
    for (const listener of listeners) listener(snapshot);
  }

  function requestConfirmation(
    details: WorkspaceConfirmationDetails,
    resume?: () => void,
  ) {
    resumeConfirmation = resume;
    state.pendingConfirmation = {
      ...details,
      id: createId(),
      originRevision: applicationRevision,
    };
  }

  function setConflict(currentRawValue: string | null) {
    applicationRevision += 1;
    externalRawValue = currentRawValue;
    setPersistence('conflict');
    requestConfirmation({
      kind: 'storage-conflict',
      externalRevision: readWorkspaceRevision(currentRawValue) ?? 0,
    });
    notify('warning', 'revision-conflict');
  }

  function unavailable(revision = state.persistence.revision) {
    setPersistence('unavailable', revision);
    notify('warning', 'storage-unavailable');
  }

  function commitDocument(
    candidate: WorkspaceDocument,
    applyOnFailure: boolean,
    expectedRevision: number | null = state.persistence.revision,
  ): boolean {
    const normalized = { ...candidate, revision: (expectedRevision ?? 0) + 1 };
    const result = store.commit({
      rawValue: encodeWorkspaceDocument(normalized),
      revision: normalized.revision,
      expectedRevision,
    });
    if (result.kind === 'committed') {
      documentState = normalized;
      setPersistence('saved', result.revision);
      externalRawValue = undefined;
      return true;
    }
    if (applyOnFailure) documentState = candidate;
    if (result.kind === 'conflict') {
      setConflict(result.currentRawValue);
    } else {
      unavailable();
    }
    return false;
  }

  function flushPersistence() {
    saveDeadline.cancel();
    if (!state.persistence.dirty) return;
    commitDocument(documentState, true);
    publish();
  }

  function schedulePersistence() {
    const { status } = state.persistence;
    if (canWrite(status)) setPersistence('saving');
    else state.persistence = { ...state.persistence, dirty: true };
    if (status !== 'conflict' && status !== 'recovery') saveDeadline.restart();
  }

  function applyLiveSession(session: TherapySession) {
    playback.dispatch({ type: 'apply-live-session', session });
  }

  function editSession(change: TherapySessionChange) {
    const stopping =
      change.type === 'select-filter' ||
      change.type === 'set-hearing-correction';
    if (stopping) playback.dispatch({ type: 'stop' });
    if (state.phase === 'ready') {
      try {
        const session = applySessionChange(documentState.session, change);
        if (!session) return;
        documentState = updateWorkspaceDocument(documentState, { session });
        applicationRevision++;
        schedulePersistence();
        if (!stopping) applyLiveSession(session);
        publish();
      } catch (error) {
        reportError(error, 'invalid-input');
      }
    }
    if (change.type !== 'set-frequency' && change.type !== 'select-filter')
      return;
    const {
      selectedFilterId,
      filterSettings,
      tinnitusMatch: { frequencyHz },
    } = documentState.session;
    if (
      state.pendingConfirmation?.kind !== 'storage-conflict' &&
      selectedFilterId === 'decorrelating-am'
    ) {
      const projectedFrequencyHz = getNearestAMProjectionHz(frequencyHz);
      if (
        filterSettings[selectedFilterId].confirmedProjectionHz !==
        projectedFrequencyHz
      )
        requestConfirmation(
          {
            kind: 'am-projection',
            exactFrequencyHz: frequencyHz,
            projectedFrequencyHz,
          },
          confirmProjection,
        );
    }
    publish();
  }

  function confirmProjection() {
    editSession({ type: 'confirm-am-projection' });
    notify('success', 'am-projection-applied');
    publish();
  }

  function reportError(error: unknown, fallback: string) {
    notify('error', error instanceof Error ? error.message : fallback);
    publish();
  }

  function recover(raw: string | null, dirty: boolean) {
    recoveryRawValue = raw;
    recoveryExpectedRevision = readWorkspaceRevision(raw);
    state.phase = 'recovery';
    setPersistence('recovery', recoveryExpectedRevision ?? null, dirty);
  }

  function openDocument(raw: string | null | undefined) {
    applicationRevision++;
    const decoded =
      typeof raw === 'string' ? decodeWorkspaceDocument(raw) : null;
    documentState =
      decoded?.kind === 'decoded'
        ? decoded.document
        : createInitialWorkspaceDocument();
    if (decoded?.kind === 'recovery') return recover(decoded.rawValue, false);
    state.phase = 'ready';
    if (decoded) {
      setPersistence('saved', documentState.revision);
      if (decoded.repairedFields.length) notify('warning', 'storage-repaired');
    } else if (raw === null) {
      setPersistence('saving', null);
      commitDocument(documentState, true, null);
    } else {
      unavailable(null);
    }
  }

  function initialize() {
    if (disposed) return;
    unsubscribeStore();
    const loaded = store.load();
    if (loaded.kind === 'stored') openDocument(loaded.rawValue);
    else openDocument(loaded.kind === 'missing' ? null : undefined);
    unsubscribeStore = store.subscribe(change => {
      if (disposed) return;
      if (change.rawValue === encodeWorkspaceDocument(documentState)) return;
      setConflict(change.rawValue);
      publish();
    });
    publish();
  }

  function commitPreset(
    candidate: WorkspaceDocument,
    successCode: string,
  ): boolean {
    saveDeadline.cancel();
    const committed = commitDocument(candidate, false);
    if (committed) {
      applicationRevision += 1;
      notify('success', successCode);
    }
    publish();
    return committed;
  }

  function loadPresetNow(id: string) {
    const preset = findAvailablePreset(documentState.presetEntries, id);
    if (!preset) return;
    const session = applyTherapyPreset(documentState.session, preset);
    const candidate = updateWorkspaceDocument(documentState, {
      session,
      loadedPresetId: id,
    });
    if (commitPreset(candidate, 'preset-loaded')) {
      playback.dispatch({ type: 'stop' });
      state.previewFrequencyHz = null;
      publish();
    }
  }

  function requestLoadOrRevert(id: string, action: 'load' | 'revert') {
    if (dirtyPresetId(documentState) !== null) {
      requestConfirmation(
        { kind: 'discard-preset-edits', presetId: id, action },
        () => loadPresetNow(id),
      );
      publish();
      return;
    }
    loadPresetNow(id);
  }

  function deletePresetNow(id: string) {
    const result = removeWorkspaceDocumentPreset(documentState, id);
    if (!result.removed) return;
    if (!commitPreset(result.document, 'preset-deleted')) return;
    deletedPreset = result.removed;
    undoDeadline.restart();
    const latest = state.notifications.at(-1);
    if (latest?.code === 'preset-deleted') {
      state.notifications = [
        ...state.notifications.slice(0, -1),
        { ...latest, field: id },
      ];
    }
    publish();
  }

  function commitEmptyWorkspace() {
    setPersistence('saving', null);
    if (commitDocument(createInitialWorkspaceDocument(), true, null))
      applicationRevision += 1;
    state.phase = 'ready';
  }

  function resolveStorageConflict(
    resolution: 'load-external' | 'overwrite-local',
  ) {
    if (externalRawValue === undefined) return;
    playback.dispatch({ type: 'stop' });
    if (resolution === 'load-external') {
      if (externalRawValue === null) {
        commitEmptyWorkspace();
      } else {
        openDocument(externalRawValue);
      }
    } else {
      const expectedRevision = readWorkspaceRevision(externalRawValue);
      if (expectedRevision === undefined) {
        recover(externalRawValue, true);
      } else if (commitDocument(documentState, true, expectedRevision)) {
        applicationRevision += 1;
      }
    }
    externalRawValue = undefined;
    state.pendingConfirmation = null;
    publish();
  }

  function resetLocalData() {
    playback.dispatch({ type: 'stop' });
    const removed = store.remove(recoveryExpectedRevision);
    if (removed.kind !== 'removed') {
      if (removed.kind === 'conflict') setConflict(removed.currentRawValue);
      else setPersistence('unavailable');
      publish();
      return;
    }
    recoveryRawValue = null;
    recoveryExpectedRevision = null;
    state.pendingConfirmation = null;
    commitEmptyWorkspace();
    publish();
  }

  function dispatch(intent: WorkspaceIntent): void {
    if (disposed || state.phase === 'booting') return;
    if ('originRevision' in intent) {
      const current = state.pendingConfirmation;
      if (
        !current ||
        current.id !== intent.confirmationId ||
        current.originRevision !== intent.originRevision ||
        applicationRevision !== intent.originRevision
      )
        return;
      if (intent.type === 'resolve-storage-conflict') {
        if (current.kind === 'storage-conflict')
          resolveStorageConflict(intent.resolution);
      } else if (intent.type === `confirm-${current.kind}`) {
        if (current.kind !== 'reset-local-data')
          state.pendingConfirmation = null;
        resumeConfirmation?.();
      }
      return;
    }
    const { session } = documentState;
    switch (intent.type) {
      case 'preview-frequency': {
        try {
          const preview = applySessionChange(session, {
            type: 'set-frequency',
            frequencyHz: intent.frequencyHz,
          });
          state.previewFrequencyHz = intent.frequencyHz;
          applyLiveSession(preview);
          publish();
        } catch {
          return;
        }
        return;
      }
      case 'cancel-frequency-preview':
        if (state.previewFrequencyHz === null) return;
        state.previewFrequencyHz = null;
        applyLiveSession(session);
        return publish();
      case 'commit-frequency':
        state.previewFrequencyHz = null;
        return editSession({
          type: 'set-frequency',
          frequencyHz: intent.frequencyHz,
        });
      case 'preview-matching-stimulus':
        return playback.dispatch({
          type: intent.type,
          match: session.tinnitusMatch,
          masterGain: session.masterGain,
        });
      case 'preview-hearing-correction':
        return playback.dispatch({
          type: intent.type,
          hearingCorrection: intent.value,
          masterGain: session.masterGain,
        });
      case 'start-therapy':
        if (getTherapySessionReadiness(session).ready) {
          playback.dispatch({ type: intent.type, session });
        }
        return;
      case 'pause-therapy':
        return playback.dispatch({ type: 'pause' });
      case 'continue-therapy':
        return playback.dispatch({ type: 'continue' });
      case 'stop-playback':
        return playback.dispatch({ type: 'stop' });
      case 'retry-playback':
        return playback.dispatch({
          type: 'retry',
          filterId: session.selectedFilterId,
        });
      case 'create-preset':
      case 'rename-preset':
      case 'update-preset': {
        try {
          const candidate = editDocumentPreset(
            documentState,
            intent,
            createId,
            now,
          );
          if (candidate)
            commitPreset(
              candidate,
              intent.type === 'create-preset'
                ? 'preset-created'
                : 'preset-updated',
            );
        } catch (error) {
          reportError(error, 'preset-error');
        }
        return;
      }
      case 'delete-preset': {
        const entry = documentState.presetEntries.find(
          candidate => presetMetadata(candidate).id === intent.id,
        );
        if (!entry) return;
        const id = intent.id;
        requestConfirmation(
          {
            kind: 'delete-preset',
            presetId: id,
            presetName: presetMetadata(entry).name,
          },
          () => deletePresetNow(id),
        );
        return publish();
      }
      case 'undo-delete-preset':
        if (!deletedPreset) return;
        if (presetMetadata(deletedPreset).id !== intent.id) return;
        if (
          commitPreset(
            restoreWorkspaceDocumentPreset(documentState, deletedPreset),
            'preset-restored',
          )
        ) {
          deletedPreset = null;
          undoDeadline.cancel();
        }
        return;
      case 'load-preset':
      case 'revert-preset':
        return requestLoadOrRevert(
          intent.id,
          intent.type === 'load-preset' ? 'load' : 'revert',
        );
      case 'request-reset-local-data':
        if (state.phase === 'ready') {
          recoveryExpectedRevision = state.persistence.revision;
        }
        requestConfirmation({ kind: 'reset-local-data' }, resetLocalData);
        return publish();
      case 'cancel-confirmation':
        if (state.pendingConfirmation?.id === intent.confirmationId) {
          state.pendingConfirmation = null;
          publish();
        }
        return;
      case 'download-recovery-data':
        if (recoveryRawValue !== null) downloadRecoveryData(recoveryRawValue);
        return;
      case 'retry-persistence':
        if (state.phase === 'recovery') initialize();
        else flushPersistence();
        return;
      case 'dismiss-notification':
        state.notifications = state.notifications.filter(
          item => item.id !== intent.id,
        );
        return publish();
      default:
        return editSession(intent);
    }
  }

  const unsubscribePlayback = playback.subscribe(publish);
  pageLifecycle?.addEventListener('pagehide', flushPersistence);
  queueMicrotask(initialize);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch,
    readSpectrum: target => playback.readSpectrum(target),
    async dispose() {
      if (disposed) return;
      flushPersistence();
      disposed = true;
      saveDeadline.cancel();
      undoDeadline.cancel();
      unsubscribeStore();
      unsubscribePlayback();
      pageLifecycle?.removeEventListener('pagehide', flushPersistence);
      listeners.clear();
      await playback.dispose();
    },
  };
}
