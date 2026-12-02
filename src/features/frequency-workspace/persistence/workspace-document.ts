import { isRecord, parseJson, recordOrEmpty } from './json';
import {
  comparePresetOrder,
  availablePresets,
  createTherapyPreset,
  renameTherapyPreset,
  replaceTherapyPresetSnapshot,
  type PresetEdit,
  findAvailablePreset,
  presetMetadata,
  snapshotTherapyPreset,
} from '../model/preset';
import { isWorkspaceRevision } from './workspace-document-revision';
import { THERAPY_FILTER_IDS } from '../model/types';
import {
  AM_MATCH_FREQUENCIES_HZ,
  createDefaultTherapySession,
  getTherapySessionReadiness,
} from '../model/session';
import {
  frequencyRange,
  gainRange,
  filterFields,
  oneOf,
  type FieldChecks,
} from '../model/session-fields';
import type {
  TherapyPreset,
  TherapySession,
  WorkspacePresetEntry,
} from '../model/types';

export const WORKSPACE_SCHEMA_VERSION = 1;
export const SESSION_SCHEMA_VERSION = 1;
export const FILTER_SETTINGS_SCHEMA_VERSION = 1;
export const PRESET_SCHEMA_VERSION = 1;

type RawRecord = Readonly<Record<string, unknown>>;
type Persisted<Kind extends WorkspacePresetEntry['kind'], Raw> = Extract<
  WorkspacePresetEntry,
  { kind: Kind }
> & {
  readonly raw: Raw;
  readonly sourceIndex: number;
};

type AvailableDocumentPreset = Persisted<'available', RawRecord>;
type UnavailableDocumentPreset = Persisted<'unavailable', unknown>;
export type WorkspaceDocumentPreset =
  | AvailableDocumentPreset
  | UnavailableDocumentPreset;
export type WorkspaceDocumentPresetEntry = WorkspacePresetEntry;

export interface WorkspaceDocument {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly session: TherapySession;
  readonly presetEntries: readonly WorkspaceDocumentPreset[];
  readonly loadedPresetId: string | null;
  readonly preservedRaw: RawRecord;
}

export type WorkspaceDocumentRecoveryReason =
  | 'malformed-json'
  | 'invalid-envelope'
  | 'newer-version';

export type WorkspaceDocumentDecodeResult =
  | {
      readonly kind: 'decoded';
      readonly document: WorkspaceDocument;
      readonly repairedFields: readonly string[];
    }
  | {
      readonly kind: 'recovery';
      readonly reason: WorkspaceDocumentRecoveryReason;
      readonly rawValue: string;
    };

function cloneJsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isNewerVersion(value: unknown, supported: number) {
  return typeof value === 'number' && value > supported;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function createInitialWorkspaceDocument(): WorkspaceDocument {
  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    revision: 1,
    session: createDefaultTherapySession(),
    presetEntries: [],
    loadedPresetId: null,
    preservedRaw: {},
  };
}

export interface WorkspaceDocumentUpdate {
  readonly session?: TherapySession;
  readonly availablePresets?: readonly TherapyPreset[];
  readonly loadedPresetId?: string | null;
}

export function updateWorkspaceDocument(
  document: WorkspaceDocument,
  {
    session,
    availablePresets,
    loadedPresetId = document.loadedPresetId,
  }: WorkspaceDocumentUpdate,
): WorkspaceDocument {
  let presetEntries = document.presetEntries;
  if (availablePresets !== undefined) {
    const existing = new Map<string, AvailableDocumentPreset>();
    const unavailable: UnavailableDocumentPreset[] = [];
    let nextSourceIndex = 0;
    for (const entry of presetEntries) {
      if (entry.kind === 'available') existing.set(entry.preset.id, entry);
      else unavailable.push(entry);
      nextSourceIndex = Math.max(nextSourceIndex, entry.sourceIndex + 1);
    }
    const ids = new Set<string>();
    const availableEntries = availablePresets.map(preset => {
      if (ids.has(preset.id))
        throw new Error(`Duplicate Therapy Preset id: ${preset.id}`);
      ids.add(preset.id);
      const previous = existing.get(preset.id);
      if (previous) return { ...previous, preset };
      return {
        kind: 'available' as const,
        preset,
        raw: {},
        sourceIndex: nextSourceIndex++,
      };
    });
    presetEntries = [...unavailable, ...availableEntries];
  }

  return {
    ...document,
    revision: document.revision + 1,
    session: session ?? document.session,
    presetEntries,
    loadedPresetId:
      findAvailablePreset(presetEntries, loadedPresetId)?.id ?? null,
  };
}

export function editDocumentPreset(
  doc: WorkspaceDocument,
  edit: PresetEdit,
  createId: () => string,
  now: () => number,
) {
  const presets = availablePresets(doc.presetEntries);
  const index =
    edit.type === 'create-preset'
      ? presets.length
      : presets.findIndex(preset => preset.id === edit.id);
  if (index < 0) return null;
  const previous = presets[index];
  const preset =
    edit.type === 'create-preset'
      ? createTherapyPreset({
          id: createId(),
          name: edit.name,
          now: now(),
          session: doc.session,
          existingPresets: presets,
        })
      : edit.type === 'rename-preset'
        ? renameTherapyPreset(previous, edit.name, now(), presets)
        : replaceTherapyPresetSnapshot(previous, doc.session, now());
  presets[index] = preset;
  return updateWorkspaceDocument(doc, {
    availablePresets: presets,
    loadedPresetId:
      edit.type === 'rename-preset' ? doc.loadedPresetId : preset.id,
  });
}

export interface RemoveWorkspaceDocumentPresetResult {
  readonly document: WorkspaceDocument;
  readonly removed: WorkspaceDocumentPreset | null;
}

export function removeWorkspaceDocumentPreset(
  document: WorkspaceDocument,
  presetId: string,
): RemoveWorkspaceDocumentPresetResult {
  const removed =
    document.presetEntries.find(
      entry => presetMetadata(entry).id === presetId,
    ) ?? null;
  if (removed === null) return { document, removed: null };

  return {
    document: {
      ...document,
      revision: document.revision + 1,
      presetEntries: document.presetEntries.filter(entry => entry !== removed),
      loadedPresetId:
        document.loadedPresetId === presetId ? null : document.loadedPresetId,
    },
    removed,
  };
}

export function restoreWorkspaceDocumentPreset(
  document: WorkspaceDocument,
  preset: WorkspaceDocumentPreset,
): WorkspaceDocument {
  const presetId = presetMetadata(preset).id;
  if (
    document.presetEntries.some(entry => presetMetadata(entry).id === presetId)
  ) {
    throw new Error(
      `A persisted Therapy Preset with id ${presetId} already exists`,
    );
  }
  return {
    ...document,
    revision: document.revision + 1,
    presetEntries: [...document.presetEntries, preset],
  };
}

function encodeMatch(match: TherapySession['tinnitusMatch'], raw: unknown) {
  const preserved = recordOrEmpty(raw);
  return {
    ...preserved,
    frequencyHz: match.frequencyHz,
    type: match.type,
    audibilityByFrequencyHz: {
      ...recordOrEmpty(preserved.audibilityByFrequencyHz),
      ...match.audibilityByFrequencyHz,
    },
  };
}

function encodeSession(session: TherapySession, raw: unknown) {
  const preserved = recordOrEmpty(raw);
  const filters = recordOrEmpty(preserved.filterSettings);
  const settings = { ...filters };
  for (const id of THERAPY_FILTER_IDS) {
    settings[id] = {
      ...recordOrEmpty(filters[id]),
      schemaVersion: FILTER_SETTINGS_SCHEMA_VERSION,
      ...session.filterSettings[id],
    };
  }
  return {
    ...preserved,
    schemaVersion: SESSION_SCHEMA_VERSION,
    tinnitusMatch: encodeMatch(session.tinnitusMatch, preserved.tinnitusMatch),
    masterGain: session.masterGain,
    selectedFilterId: session.selectedFilterId,
    filterSettings: settings,
  };
}

function encodePreset(entry: WorkspaceDocumentPreset): unknown {
  if (entry.kind === 'unavailable') {
    return entry.raw;
  }

  const preset = entry.preset;
  return {
    ...entry.raw,
    schemaVersion: PRESET_SCHEMA_VERSION,
    id: preset.id,
    name: preset.name,
    createdAt: preset.createdAt,
    updatedAt: preset.updatedAt,
    tinnitusMatch: encodeMatch(preset.tinnitusMatch, entry.raw.tinnitusMatch),
    masterGain: preset.masterGain,
    filterId: preset.filterId,
    filterSettings: {
      ...recordOrEmpty(entry.raw.filterSettings),
      ...preset.filterSettings,
      schemaVersion: FILTER_SETTINGS_SCHEMA_VERSION,
    },
  };
}

const isFilterId = oneOf(THERAPY_FILTER_IDS);
const matchChecks = {
  frequencyHz: frequencyRange.accepts,
  type: oneOf(['tone', 'noise']),
};
const isAudibility = oneOf(['unknown', 'audible', 'inaudible']);
const observationChecks = Object.fromEntries(
  AM_MATCH_FREQUENCIES_HZ.map(hz => [hz, isAudibility]),
);
const sessionChecks = {
  masterGain: gainRange.accepts,
  selectedFilterId: isFilterId,
};

function readSession(
  raw: RawRecord,
  repairs: string[],
  ids = THERAPY_FILTER_IDS,
): TherapySession | null {
  const supported = raw.schemaVersion === SESSION_SCHEMA_VERSION;
  if (isNewerVersion(raw.schemaVersion, SESSION_SCHEMA_VERSION)) return null;
  if (!supported) repairs.push('session.schemaVersion');

  // Fill a fresh default session. Version repairs precede all field repairs.
  const session = createDefaultTherapySession();
  const fieldRepairs: string[] = [];
  function read<T extends object>(
    source: unknown,
    target: T,
    checks: Partial<FieldChecks<T>>,
    path: string,
    readable = true,
  ) {
    const values = recordOrEmpty(source);
    for (const key in checks) {
      if (!Object.hasOwn(checks, key)) continue;
      const accepts = checks[key];
      const value = values[key];
      if (readable && accepts?.(value)) target[key] = value;
      else if (value !== target[key]) fieldRepairs.push(`${path}.${key}`);
    }
  }

  const source = supported ? raw : {};
  const match = recordOrEmpty(source.tinnitusMatch);
  read(match, session.tinnitusMatch, matchChecks, 'session.tinnitusMatch');
  read(
    match.audibilityByFrequencyHz,
    session.tinnitusMatch.audibilityByFrequencyHz,
    observationChecks,
    'session.tinnitusMatch.audibilityByFrequencyHz',
  );
  read(source, session, sessionChecks, 'session');

  const filters = recordOrEmpty(raw.filterSettings);
  for (const id of ids) {
    // Older documents omit CR entirely.
    if (id === 'cr-neuromodulation' && !Object.hasOwn(filters, id)) continue;
    const settings = recordOrEmpty(filters[id]);
    if (isNewerVersion(settings.schemaVersion, FILTER_SETTINGS_SCHEMA_VERSION))
      return null;
    const path = `session.filterSettings.${id}`;
    const readable =
      supported && settings.schemaVersion === FILTER_SETTINGS_SCHEMA_VERSION;
    if (!readable) repairs.push(`${path}.schemaVersion`);
    read(
      settings,
      session.filterSettings[id],
      filterFields[id],
      path,
      readable,
    );
  }
  repairs.push(...fieldRepairs);
  return session;
}

function parsePreset(
  raw: unknown,
  sourceIndex: number,
): WorkspaceDocumentPreset {
  const record = recordOrEmpty(raw);
  const name = typeof record.name === 'string' ? record.name.trim() : '';

  const unavailable = (
    reason: UnavailableDocumentPreset['reason'],
  ): UnavailableDocumentPreset => ({
    kind: 'unavailable',
    id:
      typeof record.id === 'string' && record.id
        ? record.id
        : `unavailable-${sourceIndex}`,
    name: name.slice(0, 60) || `Unavailable preset ${sourceIndex + 1}`,
    updatedAt: isTimestamp(record.updatedAt) ? record.updatedAt : 0,
    reason,
    raw: cloneJsonValue(raw),
    sourceIndex,
  });
  if (isNewerVersion(record.schemaVersion, PRESET_SCHEMA_VERSION))
    return unavailable('newer-version');
  if (record.schemaVersion !== PRESET_SCHEMA_VERSION)
    return unavailable('invalid-data');
  if (!isFilterId(record.filterId)) return unavailable('unknown-filter');

  const { id, createdAt, updatedAt, filterId, filterSettings } = record;
  if (
    typeof id !== 'string' ||
    !id ||
    !name ||
    name.length > 60 ||
    !isTimestamp(createdAt) ||
    !isTimestamp(updatedAt)
  )
    return unavailable('invalid-data');

  const repairs: string[] = [];
  const session = readSession(
    {
      schemaVersion: SESSION_SCHEMA_VERSION,
      tinnitusMatch: record.tinnitusMatch,
      masterGain: record.masterGain,
      selectedFilterId: filterId,
      filterSettings: { [filterId]: filterSettings },
    },
    repairs,
    [filterId],
  );
  if (!session || repairs.length || !getTherapySessionReadiness(session).ready)
    return unavailable('invalid-data');
  return {
    kind: 'available',
    preset: snapshotTherapyPreset(session, { id, name, createdAt, updatedAt }),
    raw: cloneJsonValue(record),
    sourceIndex,
  };
}

export function encodeWorkspaceDocument(document: WorkspaceDocument): string {
  const presets = [...document.presetEntries]
    .sort((left, right) => left.sourceIndex - right.sourceIndex)
    .map(encodePreset);

  return JSON.stringify({
    ...document.preservedRaw,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    revision: document.revision,
    session: encodeSession(document.session, document.preservedRaw.session),
    presets,
    loadedPresetId: document.loadedPresetId,
  });
}

export function decodeWorkspaceDocument(
  rawValue: string,
): WorkspaceDocumentDecodeResult {
  const recovery = (reason: WorkspaceDocumentRecoveryReason) =>
    ({ kind: 'recovery', reason, rawValue }) as const;
  const parsed = parseJson(rawValue);
  if (parsed === undefined) return recovery('malformed-json');
  if (!isRecord(parsed)) return recovery('invalid-envelope');
  if (isNewerVersion(parsed.schemaVersion, WORKSPACE_SCHEMA_VERSION)) {
    return recovery('newer-version');
  }
  if (
    !isWorkspaceRevision(parsed.revision) ||
    parsed.schemaVersion !== WORKSPACE_SCHEMA_VERSION ||
    !isRecord(parsed.session)
  ) {
    return recovery('invalid-envelope');
  }

  const repairedFields: string[] = [];
  const session = readSession(parsed.session, repairedFields);
  if (!session) return recovery('newer-version');

  const presetEntries = Array.isArray(parsed.presets)
    ? parsed.presets.map(parsePreset)
    : [];
  if (!Array.isArray(parsed.presets)) repairedFields.push('presets');
  const loadedPresetId =
    findAvailablePreset(presetEntries, parsed.loadedPresetId)?.id ?? null;
  if (parsed.loadedPresetId !== null && loadedPresetId === null)
    repairedFields.push('loadedPresetId');

  const document: WorkspaceDocument = {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    revision: parsed.revision,
    session,
    presetEntries,
    loadedPresetId,
    preservedRaw: parsed,
  };

  return { kind: 'decoded', document, repairedFields };
}

export function toWorkspacePresetEntries(
  document: WorkspaceDocument,
): WorkspaceDocumentPresetEntry[] {
  return document.presetEntries
    .map(({ raw: _raw, sourceIndex: _index, ...entry }) => entry)
    .sort((left, right) =>
      comparePresetOrder(presetMetadata(left), presetMetadata(right)),
    );
}
