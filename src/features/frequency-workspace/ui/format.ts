import type {
  Audibility,
  HearingCorrectionId,
  TherapyFilterId,
} from '../index';
import {
  frequencyPosition,
  frequencyAtRatio,
  MAX_PLOTTED_FREQUENCY_HZ,
  MIN_PLOTTED_FREQUENCY_HZ,
} from '../visualization/frequency-scale';

const groupFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
});
const decimalFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 1,
});

/** Exact value for readouts, for example "3 000 Гц". */
export function formatHz(frequencyHz: number): string {
  return `${formatHzNumber(frequencyHz)} Гц`;
}

/** Exact value without the unit, for a readout labelled in Гц. */
export function formatHzNumber(frequencyHz: number): string {
  return groupFormatter.format(Math.round(frequencyHz));
}

/** Compact value for summaries and axes, for example "2,8 кГц". */
export function formatHzShort(frequencyHz: number): string {
  if (frequencyHz < 1_000) return `${Math.round(frequencyHz)} Гц`;
  return `${decimalFormatter.format(frequencyHz / 1_000)} кГц`;
}

const audibilityText: Record<Audibility, string> = {
  audible: 'слышу',
  inaudible: 'не слышу',
  unknown: 'не проверено',
};

export function hearingCheckLabel(entry: { hz: number; value: Audibility }) {
  return `${formatHzShort(entry.hz)}: ${audibilityText[entry.value]}. Проверить`;
}

/** A frequency band as "от 2 кГц до 4 кГц". */
export function formatBandHz(bandHz: readonly [number, number]): string {
  return `от ${formatHzShort(bandHz[0])} до ${formatHzShort(bandHz[1])}`;
}

/**
 * Hearing Correction profiles as the paper names them (Yukhnovich et al.
 * 2025, Fig. 1): extra gain for high frequencies, up to 0, 15, 30 or 45 dB.
 * The stored ids are older and do not match the paper's A1/C1 band labels.
 */
export const HEARING_CORRECTION_COPY = {
  a1: { name: 'Нет', gain: 'ровно' },
  a2: { name: 'Слабая', gain: 'до +15 дБ' },
  c1: { name: 'Средняя', gain: 'до +30 дБ' },
  c2: { name: 'Сильная', gain: 'до +45 дБ' },
} as const satisfies Record<
  HearingCorrectionId,
  Record<'name' | 'gain', string>
>;

export const FILTER_COPY = {
  'white-noise': {
    notes: [],
    name: 'Белый шум с вырезом',
    hint: 'работает сразу',
    description:
      'Ровный шум, из которого убрана полоса вокруг вашей частоты. Работает сразу, без подготовки.',
  },
  'decorrelating-am': {
    notes: [
      'АМ работает после подготовки: полоса, проверка слуха и коррекция в модуле ниже.',
      'В исследовании АМ слушали около часа в день 6 недель, не больше 60 минут подряд и не громче 60 % от максимума устройства.',
    ],
    name: 'АМ-терапия',
    hint: 'эксперимент, нужна подготовка',
    description:
      'Амплитудная модуляция октавной полосы рядом с вашей частотой (De-correlating AM). Перед запуском нужно подтвердить полосу, проверить слух и выбрать коррекцию.',
  },
  'cr-neuromodulation': {
    notes: [
      'Тоны и шум под ними настраиваются в модуле ниже.',
      'В исследованиях ACRN тоны слушали по 4–6 часов в день несколько месяцев. Это экспериментальный метод: в контролируемом испытании он не превзошёл плацебо.',
    ],
    name: 'CR-тоны',
    hint: 'эксперимент, без подготовки',
    description:
      'Четыре тона вокруг вашей частоты в случайном порядке (CR-нейромодуляция, ACRN). Нужна точно подобранная частота от 500 до 10 000 Гц.',
  },
} as const satisfies Record<
  TherapyFilterId,
  Record<'name' | 'hint' | 'description', string> & { notes: readonly string[] }
>;

const SLIDER_STEPS = 1_000;

export function sliderPositionFromHz(frequencyHz: number): number {
  return Math.round(frequencyPosition(frequencyHz, SLIDER_STEPS));
}

export function hzFromSliderPosition(position: number): number {
  return Math.round(frequencyAtRatio(position / SLIDER_STEPS));
}

export function clampHz(frequencyHz: number): number {
  return Math.min(
    MAX_PLOTTED_FREQUENCY_HZ,
    Math.max(MIN_PLOTTED_FREQUENCY_HZ, Math.round(frequencyHz)),
  );
}
