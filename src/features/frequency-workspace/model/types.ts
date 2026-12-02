export const THERAPY_FILTER_LABELS = {
  'white-noise': 'White Noise',
  'decorrelating-am': 'De-correlating AM',
  'cr-neuromodulation': 'CR Neuromodulation',
} as const;

export type TherapyFilterId = keyof typeof THERAPY_FILTER_LABELS;
export const THERAPY_FILTER_IDS = Object.keys(
  THERAPY_FILTER_LABELS,
) as readonly TherapyFilterId[];

export type TinnitusType = 'tone' | 'noise';

export type Audibility = 'unknown' | 'audible' | 'inaudible';

export const HEARING_CORRECTIONS = ['a1', 'a2', 'c1', 'c2'] as const;
export type HearingCorrectionId = (typeof HEARING_CORRECTIONS)[number];

export interface TinnitusMatch {
  readonly frequencyHz: number;
  readonly type: TinnitusType;
  readonly audibilityByFrequencyHz: Readonly<Record<string, Audibility>>;
}

export interface WhiteNoiseSettings {
  readonly q: number;
}

export interface DecorrelatingAMSettings {
  readonly hearingCorrection: HearingCorrectionId | null;
  readonly confirmedProjectionHz: number | null;
}

/** The tones come from the Tinnitus Frequency; the settings mix in notched noise. */
export interface CRNeuromodulationSettings {
  readonly notchedNoise: boolean;
  /** Linear gain of the notched noise relative to the full-scale tones. */
  readonly noiseLevel: number;
  readonly notchQ: number;
}

export interface TherapyFilterSettings {
  readonly 'white-noise': WhiteNoiseSettings;
  readonly 'decorrelating-am': DecorrelatingAMSettings;
  readonly 'cr-neuromodulation': CRNeuromodulationSettings;
}

export interface TherapySession<Id extends TherapyFilterId = TherapyFilterId> {
  readonly tinnitusMatch: TinnitusMatch;
  readonly masterGain: number;
  readonly selectedFilterId: Id;
  readonly filterSettings: TherapyFilterSettings;
}

interface TherapyPresetBase {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly tinnitusMatch: TinnitusMatch;
  readonly masterGain: number;
}

export type PresetFilter<Id extends TherapyFilterId = TherapyFilterId> = {
  [K in Id]: {
    readonly filterId: K;
    readonly filterSettings: TherapyFilterSettings[K];
  };
}[Id];
export type TherapyPreset = TherapyPresetBase & PresetFilter;

export type WorkspacePresetEntry =
  | { readonly kind: 'available'; readonly preset: TherapyPreset }
  | {
      readonly kind: 'unavailable';
      readonly id: string;
      readonly name: string;
      readonly updatedAt: number;
      readonly reason: 'unknown-filter' | 'newer-version' | 'invalid-data';
    };

export interface TherapyFilterDescription {
  readonly id: TherapyFilterId;
  readonly label: string;
  readonly experimental: boolean;
  readonly ready: boolean;
  readonly unavailableReason: string | null;
}
