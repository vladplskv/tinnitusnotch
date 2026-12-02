import type { Intent } from '../intent';
import type {
  TherapyFilterId,
  PresetFilter,
  TherapyPreset,
  TherapySession,
  TinnitusMatch,
  WorkspacePresetEntry,
} from './types';
import { filterFields } from './session-fields';
import { getTherapySessionReadiness } from './session';

export type PresetEdit =
  | Intent<'create-preset', { name: string }>
  | Intent<'rename-preset', { id: string; name: string }>
  | Intent<'update-preset', { id: string }>;

export interface CreateTherapyPresetInput {
  readonly id: string;
  readonly name: string;
  readonly now: number;
  readonly session: TherapySession;
  readonly existingPresets?: readonly TherapyPreset[];
}

function cloneTinnitusMatch(match: TinnitusMatch): TinnitusMatch {
  return {
    ...match,
    audibilityByFrequencyHz: { ...match.audibilityByFrequencyHz },
  };
}

export function isTherapyPresetNameTaken(
  name: string,
  existingPresets: readonly Pick<TherapyPreset, 'id' | 'name'>[],
  excludedId?: string,
): boolean {
  const normalized = name.trim();
  return existingPresets.some(
    preset =>
      preset.id !== excludedId &&
      preset.name.localeCompare(normalized, undefined, {
        sensitivity: 'accent',
      }) === 0,
  );
}

function availableName(
  name: string,
  existingPresets?: readonly TherapyPreset[],
  excludedId?: string,
) {
  const normalized = name.trim();
  if (!normalized || normalized.length > 60)
    throw new RangeError(
      'Therapy Preset name must contain between 1 and 60 characters',
    );
  if (
    existingPresets &&
    isTherapyPresetNameTaken(normalized, existingPresets, excludedId)
  )
    throw new Error(`A Therapy Preset named "${normalized}" already exists`);
  return normalized;
}

export const normalizeTherapyPresetName = (name: string) => availableName(name);

function assertSessionIsReady(session: TherapySession) {
  const readiness = getTherapySessionReadiness(session);
  if (!readiness.ready) {
    throw new Error(
      `Therapy Session is not ready: ${readiness.issues.join(', ')}`,
    );
  }
}

export function snapshotPresetFilter<Id extends TherapyFilterId>({
  selectedFilterId: filterId,
  filterSettings,
}: TherapySession<Id>): PresetFilter<Id> {
  return { filterId, filterSettings: { ...filterSettings[filterId] } };
}

export function snapshotTherapyPreset(
  session: TherapySession,
  metadata: Pick<TherapyPreset, 'id' | 'name' | 'createdAt' | 'updatedAt'>,
): TherapyPreset {
  return {
    ...metadata,
    tinnitusMatch: cloneTinnitusMatch(session.tinnitusMatch),
    masterGain: session.masterGain,
    ...snapshotPresetFilter(session),
  };
}

export function createTherapyPreset({
  id,
  name,
  now,
  session,
  existingPresets,
}: CreateTherapyPresetInput): TherapyPreset {
  assertSessionIsReady(session);
  return snapshotTherapyPreset(session, {
    id,
    name: availableName(name, existingPresets),
    createdAt: now,
    updatedAt: now,
  });
}

export function replaceTherapyPresetSnapshot(
  { id, name, createdAt, filterId }: TherapyPreset,
  session: TherapySession,
  updatedAt: number,
): TherapyPreset {
  if (filterId !== session.selectedFilterId)
    throw new Error(
      'A preset can only be updated for its existing Therapy Filter',
    );
  assertSessionIsReady(session);
  return snapshotTherapyPreset(session, { id, name, createdAt, updatedAt });
}

export function renameTherapyPreset(
  preset: TherapyPreset,
  name: string,
  now: number,
  existingPresets: readonly TherapyPreset[],
): TherapyPreset {
  return {
    ...preset,
    name: availableName(name, existingPresets, preset.id),
    updatedAt: now,
  };
}

export function applyTherapyPreset(
  current: TherapySession,
  preset: TherapyPreset,
): TherapySession {
  const tinnitusMatch =
    preset.filterId === 'decorrelating-am'
      ? cloneTinnitusMatch(preset.tinnitusMatch)
      : {
          ...current.tinnitusMatch,
          frequencyHz: preset.tinnitusMatch.frequencyHz,
          type: preset.tinnitusMatch.type,
        };

  return {
    ...current,
    tinnitusMatch,
    masterGain: preset.masterGain,
    selectedFilterId: preset.filterId,
    filterSettings: {
      ...current.filterSettings,
      [preset.filterId]: { ...preset.filterSettings },
    },
  };
}

function fieldsDiffer<T extends object>(
  current: T,
  saved: T,
  keys: Partial<Record<keyof T, unknown>> = saved,
) {
  for (const key in keys) {
    if (Object.hasOwn(keys, key) && current[key] !== saved[key]) return true;
  }
  return false;
}

export function isSessionDirtyForPreset(
  session: TherapySession,
  preset: TherapyPreset,
): boolean {
  const { filterId, tinnitusMatch: saved } = preset;
  const { tinnitusMatch: match, filterSettings } = session;
  return (
    session.selectedFilterId !== filterId ||
    match.frequencyHz !== saved.frequencyHz ||
    match.type !== saved.type ||
    session.masterGain !== preset.masterGain ||
    fieldsDiffer(
      filterSettings[filterId],
      preset.filterSettings,
      filterFields[filterId],
    ) ||
    (filterId === 'decorrelating-am' &&
      fieldsDiffer(
        match.audibilityByFrequencyHz,
        saved.audibilityByFrequencyHz,
      ))
  );
}

export function presetMetadata(entry: WorkspacePresetEntry) {
  return entry.kind === 'available' ? entry.preset : entry;
}

export function availablePresets(entries: readonly WorkspacePresetEntry[]) {
  return entries.flatMap(entry =>
    entry.kind === 'available' ? [entry.preset] : [],
  );
}

export function findAvailablePreset(
  entries: readonly WorkspacePresetEntry[],
  id: unknown,
) {
  for (const entry of entries) {
    if (entry.kind === 'available' && entry.preset.id === id)
      return entry.preset;
  }
  return null;
}

type PresetOrder = Pick<TherapyPreset, 'updatedAt' | 'id'>;

export function comparePresetOrder(left: PresetOrder, right: PresetOrder) {
  return right.updatedAt - left.updatedAt || left.id.localeCompare(right.id);
}

export function sortTherapyPresets(presets: readonly TherapyPreset[]) {
  return [...presets].sort(comparePresetOrder);
}
