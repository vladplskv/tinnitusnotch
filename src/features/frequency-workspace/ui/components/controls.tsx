import type {
  FrequencyWorkspace,
  TherapyFilterDescription,
  TherapyPlaybackSnapshot,
  TherapySession,
  WorkspaceIntent,
  WorkspaceSnapshot,
} from '../../index';
import { createFrequencyInputRateLimiter } from '../../visualization/frequency-input-rate-limiter';
import {
  FILTER_COPY,
  HEARING_CORRECTION_COPY,
  clampHz,
  formatHzShort,
  hzFromSliderPosition,
  sliderPositionFromHz,
} from '../format';
import { Button } from '@ui-sdk/solid/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@ui-sdk/solid/segmented-control';
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  createSliderController,
} from '@ui-sdk/solid/slider';
import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js';

export interface WorkspaceProps {
  readonly snapshot: WorkspaceSnapshot;
  readonly session: TherapySession;
  readonly selectedFilter: TherapyFilterDescription;
  readonly dispatch: FrequencyWorkspace['dispatch'];
  readonly readSpectrum: FrequencyWorkspace['readSpectrum'];
}

export function haptic(durationMs = 6) {
  try {
    navigator.vibrate?.(durationMs);
  } catch {
    /* unsupported */
  }
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function createFrequencyControl(
  dispatch: (intent: WorkspaceIntent) => void,
) {
  const limiter = createFrequencyInputRateLimiter({
    now: () => performance.now(),
    schedule: (callback, delayMs) => {
      const timeout = window.setTimeout(callback, delayMs);
      return () => window.clearTimeout(timeout);
    },
    onPreview: frequencyHz =>
      dispatch({ type: 'preview-frequency', frequencyHz }),
    onCommit: frequencyHz =>
      dispatch({ type: 'commit-frequency', frequencyHz }),
  });
  onCleanup(limiter.dispose);
  return limiter;
}

export const displayedFrequency = (props: WorkspaceProps) =>
  props.snapshot.previewFrequencyHz ?? props.session.tinnitusMatch.frequencyHz;

export const groupedDigits = (frequencyHz: number) =>
  new Intl.NumberFormat('ru-RU').format(Math.round(frequencyHz));

const MIN_Q = 0.1;
const MAX_Q = 5;

function notchOctaves(q: number): number {
  const term = Math.sqrt(1 / (q * q) + 4);
  return Math.log2((term + 1 / q) / (term - 1 / q));
}

export function qFromOctaves(octaves: number): number {
  const ratio = 2 ** octaves;
  const q = Math.sqrt(ratio) / (ratio - 1);
  return Math.round(Math.min(MAX_Q, Math.max(MIN_Q, q)) * 100) / 100;
}

export const widthFromQ = (q: number) =>
  Math.log(q / MAX_Q) / Math.log(MIN_Q / MAX_Q);
export const qFromWidth = (width: number) =>
  Math.round(MAX_Q * (MIN_Q / MAX_Q) ** clamp01(width) * 100) / 100;
export function qFromWidthInput(
  currentQ: number,
  width: number,
  stepDirection: -1 | 0 | 1 = 0,
): number {
  const mapped = qFromWidth(width);
  if (stepDirection > 0 && mapped >= currentQ) {
    return Math.round(Math.max(MIN_Q, currentQ - 0.01) * 100) / 100;
  }
  if (stepDirection < 0 && mapped <= currentQ) {
    return Math.round(Math.min(MAX_Q, currentQ + 0.01) * 100) / 100;
  }
  return mapped;
}

export const octaveText = (q: number) =>
  `${new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(notchOctaves(q))} окт.`;

export function transportAction(snapshot: WorkspaceSnapshot): {
  readonly label: string;
  readonly intent: WorkspaceIntent | null;
  readonly state: 'start' | 'pause' | 'continue' | 'retry';
} {
  const caps = snapshot.capabilities;
  if (caps.canPause)
    return {
      label: 'Пауза',
      intent: { type: 'pause-therapy' },
      state: 'pause',
    };
  if (caps.canContinue)
    return {
      label: 'Продолжить',
      intent: { type: 'continue-therapy' },
      state: 'continue',
    };
  if (snapshot.playback.status === 'error')
    return {
      label: 'Повторить',
      intent: { type: 'retry-playback' },
      state: 'retry',
    };
  return {
    label: 'Начать терапию',
    intent: caps.canStart ? { type: 'start-therapy' } : null,
    state: 'start',
  };
}

export function playbackText(
  session: TherapySession,
  playback: TherapyPlaybackSnapshot,
): string {
  switch (playback.status) {
    case 'starting':
      return 'Запускаем звук…';
    case 'stopping':
      return 'Останавливаем…';
    case 'previewing':
      if (playback.source.kind === 'hearing-correction-preview')
        return `Звучит коррекция «${HEARING_CORRECTION_COPY[playback.source.hearingCorrection].name}»`;
      return `Звучит ${session.tinnitusMatch.type === 'tone' ? 'тон' : 'шум'} ${formatHzShort(session.tinnitusMatch.frequencyHz)}`;
    case 'playing':
      return `Терапия: ${FILTER_COPY[session.selectedFilterId].name}`;
    case 'paused':
      return 'Пауза';
    case 'error':
      return 'Звук не запустился';
    default:
      return 'Тишина';
  }
}

const stimulusPlaying = (playback: TherapyPlaybackSnapshot) =>
  playback.source.kind === 'matching-stimulus' &&
  (playback.status === 'previewing' || playback.status === 'starting');

export const audibilityEntries = (session: TherapySession) =>
  Object.entries(session.tinnitusMatch.audibilityByFrequencyHz)
    .map(([hz, value]) => ({ hz: Number(hz), value }))
    .filter(entry => Number.isFinite(entry.hz))
    .sort((left, right) => left.hz - right.hz);

export const HEARING_CORRECTIONS = ['a1', 'a2', 'c1', 'c2'] as const;

const SLIDER_STEP_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

interface FaderProps {
  readonly label: string;
  readonly value: number;
  readonly valueText: string;
  readonly formatValue?: (value: number) => string;
  readonly resolution?: number;
  readonly detents?: number;
  readonly ticks?: readonly { readonly at: number; readonly label?: string }[];
  readonly fill?: boolean;
  readonly disabled?: boolean;
  readonly onInput: (
    value: number,
    stepDirection?: -1 | 0 | 1,
  ) => number | void;
  readonly onCommit: (value: number) => void;
  readonly onCancel?: () => void;
}

export function Fader(props: FaderProps) {
  const resolution = () => props.resolution ?? 100;
  const currentRaw = () => Math.round(clamp01(props.value) * resolution());
  const controller = createSliderController<number>();
  const [activeRaw, setActiveRaw] = createSignal<number | null>(null);
  const [activeReason, setActiveReason] = createSignal<string | null>(null);
  const [touchDragging, setTouchDragging] = createSignal(false);
  const displayedRaw = () => activeRaw() ?? currentRaw();
  let trackElement: HTMLDivElement | undefined;
  let lastDetent = -1;
  let lastTouchRaw = Number.NaN;
  let applyingTouchValue = false;
  let interactionStartRaw: number | null = null;
  let activePointerId: number | null = null;
  let disposed = false;
  let clearPointerEnd: (() => void) | null = null;
  let touchPointer: {
    readonly id: number;
    readonly startX: number;
    readonly startY: number;
    readonly startRaw: number;
    readonly offset: number;
  } | null = null;

  const stopWatchingPointerEnd = () => {
    clearPointerEnd?.();
    clearPointerEnd = null;
    activePointerId = null;
  };

  const endInteraction = (expected: 'pointer' | 'step-key') => {
    if (disposed) return;
    const reason = activeReason();
    if (expected === 'step-key' && reason !== 'step-key') return;
    if (expected === 'pointer' && reason === 'step-key') return;
    stopWatchingPointerEnd();
    const raw = activeRaw();
    if (raw === null) return;
    const start = interactionStartRaw;
    interactionStartRaw = null;
    setActiveRaw(null);
    setActiveReason(null);
    if (start !== null && raw === start && props.onCancel) {
      props.onCancel();
    } else {
      props.onCommit(toUnit(raw));
    }
  };

  const scheduleKeyEnd = () => {
    if (activeReason() !== 'step-key') return;
    queueMicrotask(() => endInteraction('step-key'));
  };

  const watchPointerEnd = (pointerId: number | null) => {
    if (pointerId !== null) activePointerId = pointerId;
    if (clearPointerEnd || typeof window === 'undefined') return;
    const handleEnd = (event: PointerEvent) => {
      if (activePointerId !== null && event.pointerId !== activePointerId) {
        return;
      }
      endInteraction('pointer');
    };
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    clearPointerEnd = () => {
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
    };
  };

  onCleanup(() => {
    disposed = true;
    stopWatchingPointerEnd();
  });

  const toUnit = (raw: number) => clamp01(raw / resolution());

  const applyTouchValue = (raw: number) => {
    applyingTouchValue = true;
    try {
      controller.setValue(raw);
    } finally {
      applyingTouchValue = false;
    }
  };

  const buzzDetent = (unit: number) => {
    if (!props.detents) return;
    const detent = Math.floor(unit * props.detents);
    if (detent !== lastDetent) {
      haptic(detent === 0 || detent === props.detents ? 14 : 5);
      lastDetent = detent;
    }
  };

  const unclampedRawAt = (clientX: number) => {
    const rect = trackElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return currentRaw();
    return Math.round(((clientX - rect.left) / rect.width) * resolution());
  };

  const touchRawAt = (clientX: number, offset: number) =>
    Math.min(resolution(), Math.max(0, unclampedRawAt(clientX) - offset));

  const isPointerReason = (reason: string | null) =>
    reason === 'drag' || reason === 'track-press';

  const conflictsWithOwner = (reason: string) => {
    const owner = activeReason();
    if (touchDragging()) {
      return (
        reason === 'step-key' ||
        isPointerReason(reason) ||
        reason === 'accessibility-adjust'
      );
    }
    if (isPointerReason(owner)) {
      return reason === 'step-key' || reason === 'accessibility-adjust';
    }
    if (owner === 'step-key') {
      return (
        isPointerReason(reason) ||
        reason === 'accessibility-adjust' ||
        (reason === 'imperative' && applyingTouchValue)
      );
    }
    return false;
  };

  const finishTouch = (event: PointerEvent, commit: boolean) => {
    if (!touchPointer || touchPointer.id !== event.pointerId) return;
    const { startRaw, offset } = touchPointer;
    touchPointer = null;
    if (!touchDragging()) return;
    setTouchDragging(false);
    if (activeReason() !== null) return;
    const raw = touchRawAt(event.clientX, offset);
    if (raw === startRaw && props.onCancel) {
      props.onCancel();
      return;
    }
    if (raw !== lastTouchRaw) {
      lastTouchRaw = raw;
      applyTouchValue(raw);
    }
    if (commit) props.onCommit(toUnit(raw));
  };

  return (
    <Slider
      class="fw-fader"
      data-fill={props.fill ? 'true' : undefined}
      controller={controller}
      min={0}
      max={resolution()}
      step={1}
      value={displayedRaw()}
      disabled={props.disabled}
      format={raw =>
        activeReason() === 'step-key' || raw === currentRaw()
          ? props.valueText
          : props.formatValue
            ? props.formatValue(toUnit(raw))
            : props.valueText
      }
      onValueChange={(raw, details) => {
        if (conflictsWithOwner(details.reason)) {
          details.cancel();
          return;
        }
        if (!applyingTouchValue && !touchDragging()) {
          touchPointer = null;
        }
        const prev = controller.getValue() ?? displayedRaw();
        const unit = toUnit(raw);
        buzzDetent(unit);
        const discreteStep =
          details.reason === 'step-key' ||
          details.reason === 'accessibility-adjust';
        const stepDirection: -1 | 0 | 1 = discreteStep
          ? raw > prev
            ? 1
            : raw < prev
              ? -1
              : 0
          : 0;
        const resolvedUnit = props.onInput(unit, stepDirection);
        if (
          details.reason === 'drag' ||
          details.reason === 'track-press' ||
          details.reason === 'step-key'
        ) {
          if (activeRaw() === null) interactionStartRaw = prev;
          const nextRaw =
            details.reason === 'step-key' && typeof resolvedUnit === 'number'
              ? Math.round(clamp01(resolvedUnit) * resolution())
              : raw;
          setActiveRaw(nextRaw);
          setActiveReason(details.reason);
          if (details.reason !== 'step-key') {
            watchPointerEnd(
              details.event instanceof PointerEvent
                ? details.event.pointerId
                : null,
            );
          }
        }
        // Controlled sliders sync props asynchronously; commit single-shot adjustments and agent calls here.
        if (
          details.reason === 'accessibility-adjust' ||
          (details.reason === 'imperative' && !applyingTouchValue)
        ) {
          props.onCommit(unit);
        }
      }}
      onValueCommit={(raw, details) => {
        if (conflictsWithOwner(details.reason)) return;
        stopWatchingPointerEnd();
        interactionStartRaw = null;
        setActiveRaw(null);
        setActiveReason(null);
        if (details.reason === 'accessibility-adjust') return;
        props.onCommit(toUnit(raw));
      }}
    >
      <SliderControl
        class="fw-fader__control"
        render={controlProps => <div {...controlProps} style={undefined} />}
        onKeyUp={event => {
          if (SLIDER_STEP_KEYS.has(event.key)) scheduleKeyEnd();
        }}
        onFocusOut={scheduleKeyEnd}
        onPointerDown={event => {
          if (props.disabled || event.button !== 0) return;
          if (event.pointerType === 'mouse') {
            if (touchDragging() || activeReason() === 'step-key') {
              event.preventDefault();
            }
            return;
          }
          // Skip immediate press-to-seek on touch so vertical swipes still scroll the page.
          event.preventDefault();
          if (touchPointer || activeReason() !== null) return;
          const startRaw = currentRaw();
          const pressedThumb =
            event.target instanceof Element &&
            event.target.closest('[data-slot="slider-thumb"]') !== null;
          touchPointer = {
            id: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startRaw,
            offset: pressedThumb ? unclampedRawAt(event.clientX) - startRaw : 0,
          };
          lastTouchRaw = Number.NaN;
        }}
        onPointerMove={event => {
          if (!touchPointer || touchPointer.id !== event.pointerId) return;
          if (activeReason() !== null) {
            touchPointer = null;
            setTouchDragging(false);
            return;
          }
          if (!touchDragging()) {
            if (currentRaw() !== touchPointer.startRaw) {
              touchPointer = null;
              return;
            }
            const deltaX = Math.abs(event.clientX - touchPointer.startX);
            const deltaY = Math.abs(event.clientY - touchPointer.startY);
            if (deltaX <= 8 || deltaX <= deltaY) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget
              .querySelector<HTMLElement>('[data-slot="slider-thumb-input"]')
              ?.focus({ preventScroll: true });
            setTouchDragging(true);
          }
          event.preventDefault();
          const raw = touchRawAt(event.clientX, touchPointer.offset);
          if (raw !== lastTouchRaw) {
            lastTouchRaw = raw;
            applyTouchValue(raw);
          }
        }}
        onPointerUp={event => finishTouch(event, true)}
        onPointerCancel={event => finishTouch(event, true)}
      >
        <div class="fw-fader__scale" aria-hidden="true">
          <For each={props.ticks ?? []}>
            {tick => (
              <>
                <span
                  class="fw-fader__tick"
                  data-major={tick.label ? 'true' : undefined}
                  style={{ '--at': String(tick.at) }}
                />
                <Show when={tick.label}>
                  <span
                    class="fw-fader__label"
                    style={{ '--at': String(tick.at) }}
                  >
                    {tick.label}
                  </span>
                </Show>
              </>
            )}
          </For>
        </div>
        <SliderTrack
          class="fw-fader__track"
          ref={element => {
            trackElement = element;
          }}
        >
          <Show when={props.fill}>
            <SliderIndicator class="fw-fader__indicator" />
          </Show>
          <SliderThumb
            class="fw-fader__thumb"
            data-touch-dragging={touchDragging() ? '' : undefined}
            aria-label={props.label}
          />
        </SliderTrack>
      </SliderControl>
    </Slider>
  );
}

const NUDGES = [
  { label: '«', title: 'Октавой ниже', ratio: 0.5 },
  { label: '‹', title: 'Полутоном ниже', ratio: 2 ** (-1 / 12) },
  { label: '›', title: 'Полутоном выше', ratio: 2 ** (1 / 12) },
  { label: '»', title: 'Октавой выше', ratio: 2 },
];

export function FrequencyNudges(props: {
  readonly frequencyHz: number;
  readonly disabled?: boolean;
  readonly onCommit: (frequencyHz: number) => void;
}) {
  return (
    <div class="fw-nudges" role="group" aria-label="Шаг частоты">
      <For each={NUDGES}>
        {nudge => (
          <Button
            class="fw-key fw-key--square"
            title={nudge.title}
            aria-label={nudge.title}
            disabled={props.disabled}
            onClick={() => {
              haptic(8);
              props.onCommit(clampHz(props.frequencyHz * nudge.ratio));
            }}
          >
            {nudge.label}
          </Button>
        )}
      </For>
    </div>
  );
}

export const faderFromHz = (frequencyHz: number) =>
  sliderPositionFromHz(frequencyHz) / 1_000;
export const hzFromFader = (value: number) =>
  hzFromSliderPosition(value * 1_000);

export function frequencyFromFaderInput(
  currentHz: number,
  unit: number,
  stepDirection: -1 | 0 | 1 = 0,
): number {
  const mapped = hzFromFader(unit);
  if (stepDirection > 0 && mapped <= currentHz) return clampHz(currentHz + 1);
  if (stepDirection < 0 && mapped >= currentHz) return clampHz(currentHz - 1);
  return mapped;
}

export function createFrequencyFader(
  props: Pick<WorkspaceProps, 'snapshot' | 'session' | 'dispatch'>,
  limiter: ReturnType<typeof createFrequencyControl>,
) {
  const [steppedHz, setSteppedHz] = createSignal<number | null>(null);
  let pendingSteppedHz: number | null = null;
  const displayedHz = () =>
    props.snapshot.previewFrequencyHz ??
    props.session.tinnitusMatch.frequencyHz;
  const activeHz = () => steppedHz() ?? displayedHz();

  const updateSteppedHz = (next: number | null) => {
    pendingSteppedHz = next;
    setSteppedHz(next);
  };

  return {
    valueText: () => formatHzShort(activeHz()),
    onInput(unit: number, stepDirection: -1 | 0 | 1 = 0) {
      const baseHz =
        stepDirection !== 0
          ? (pendingSteppedHz ?? displayedHz())
          : displayedHz();
      const nextHz = frequencyFromFaderInput(baseHz, unit, stepDirection);
      updateSteppedHz(stepDirection !== 0 ? nextHz : null);
      limiter.preview(nextHz);
      return faderFromHz(nextHz);
    },
    onCommit(unit: number) {
      const nextHz = pendingSteppedHz ?? hzFromFader(unit);
      updateSteppedHz(null);
      limiter.commit(nextHz);
    },
    onCancel() {
      updateSteppedHz(null);
      limiter.dispose();
      if (props.snapshot.previewFrequencyHz !== null) {
        props.dispatch({ type: 'cancel-frequency-preview' });
      }
    },
  };
}

interface RockerProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly orientation?: 'horizontal' | 'vertical';
  readonly options: readonly {
    readonly value: T;
    readonly label: string;
    readonly hint?: string;
  }[];
  readonly disabled?: boolean;
  readonly onChange: (value: T) => void;
}

export function Rocker<T extends string>(props: RockerProps<T>) {
  const optionValues = createMemo(() => props.options.map(o => o.value));
  const optionFor = (value: T) =>
    props.options.find(option => option.value === value);

  return (
    <SegmentedControl<T>
      class="fw-rocker"
      aria-label={props.label}
      orientation={props.orientation}
      value={props.value}
      disabled={props.disabled}
      onValueChange={next => {
        if (next === null || next === props.value) return;
        haptic(10);
        props.onChange(next);
      }}
    >
      <For each={optionValues()}>
        {value => {
          const option = () => optionFor(value);
          return (
            <SegmentedControlItem value={value} class="fw-rocker__side">
              <span class="fw-rocker__label">{option()?.label}</span>
              <Show when={option()?.hint}>
                <span class="fw-rocker__hint">{option()?.hint}</span>
              </Show>
            </SegmentedControlItem>
          );
        }}
      </For>
    </SegmentedControl>
  );
}

const SCRUB_PX_PER_OCTAVE = 140;
const SCRUB_DEAD_ZONE_PX = 6;

interface ListenKeyProps {
  readonly class?: string;
  readonly snapshot: WorkspaceSnapshot;
  readonly session: TherapySession;
  readonly dispatch: FrequencyWorkspace['dispatch'];
  readonly label?: string;
}

export function ListenKey(props: ListenKeyProps) {
  const limiter = createFrequencyControl(props.dispatch);
  const [held, setHeld] = createSignal(false);
  const [direction, setDirection] = createSignal<-1 | 0 | 1>(0);
  let drag: {
    readonly x: number;
    readonly hz: number;
    moved: boolean;
    semitone: number;
  } | null = null;
  let tunedHz: number | null = null;

  const canEdit = () => props.snapshot.capabilities.canEdit;
  const semitoneOf = (hz: number) => Math.round(12 * Math.log2(hz));

  const press = () => {
    if (held() || !props.snapshot.capabilities.canPreviewMatchingStimulus)
      return false;
    setHeld(true);
    tunedHz = null;
    haptic(12);
    props.dispatch({ type: 'preview-matching-stimulus' });
    return true;
  };
  const tune = (hz: number) => {
    const next = clampHz(hz);
    if (drag && semitoneOf(next) !== drag.semitone) {
      drag.semitone = semitoneOf(next);
      haptic(drag.semitone % 12 === 0 ? 12 : 4);
    }
    tunedHz = next;
    limiter.preview(next);
  };
  const release = () => {
    if (!held()) return;
    setHeld(false);
    setDirection(0);
    drag = null;
    props.dispatch({ type: 'stop-playback' });
    if (tunedHz !== null) limiter.commit(tunedHz);
    tunedHz = null;
  };

  return (
    <Button
      class={`fw-hold fw-listen ${props.class ?? ''}`}
      data-active={
        held() || stimulusPlaying(props.snapshot.playback) ? 'true' : undefined
      }
      data-direction={held() ? String(direction()) : undefined}
      disabled={
        !held() && !props.snapshot.capabilities.canPreviewMatchingStimulus
      }
      aria-pressed={held() ? 'true' : 'false'}
      aria-keyshortcuts="Space ArrowLeft ArrowRight"
      aria-description="Держите, чтобы слушать. Не отпуская, ведите влево или вправо, чтобы менять частоту."
      onPointerDown={event => {
        if (event.button !== 0 || !press()) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const hz = props.session.tinnitusMatch.frequencyHz;
        drag = { x: event.clientX, hz, moved: false, semitone: semitoneOf(hz) };
      }}
      onPointerMove={event => {
        if (!drag || !canEdit()) return;
        const dx = event.clientX - drag.x;
        if (!drag.moved && Math.abs(dx) < SCRUB_DEAD_ZONE_PX) return;
        drag.moved = true;
        setDirection(dx < 0 ? -1 : dx > 0 ? 1 : 0);
        tune(drag.hz * 2 ** (dx / SCRUB_PX_PER_OCTAVE));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={event => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          if (!event.repeat) press();
          return;
        }
        if (!held() || !canEdit()) return;
        const step =
          event.key === 'ArrowRight' || event.key === 'ArrowUp'
            ? 1
            : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
              ? -1
              : 0;
        if (step === 0) return;
        event.preventDefault();
        setDirection(step);
        haptic(4);
        tune(
          (tunedHz ?? props.session.tinnitusMatch.frequencyHz) *
            2 ** (step / 12),
        );
      }}
      onKeyUp={event => {
        if (event.key === ' ' || event.key === 'Enter') release();
      }}
      onBlur={release}
      onContextMenu={event => event.preventDefault()}
    >
      <span class="fw-listen__arrow" data-side="low" aria-hidden="true">
        ‹
      </span>
      <span class="fw-led" />
      <span class="fw-listen__text">
        <span>{props.label ?? 'Слушать'}</span>
        <small>
          {held()
            ? formatHzShort(
                props.snapshot.previewFrequencyHz ??
                  props.session.tinnitusMatch.frequencyHz,
              )
            : 'держите и ведите в сторону'}
        </small>
      </span>
      <span class="fw-listen__arrow" data-side="high" aria-hidden="true">
        ›
      </span>
    </Button>
  );
}

export function Glyph(props: {
  readonly name:
    | 'play'
    | 'pause'
    | 'stop'
    | 'ear'
    | 'book'
    | 'retry'
    | 'volume'
    | 'mute';
}) {
  return (
    <svg class="fw-glyph" viewBox="0 0 16 16" aria-hidden="true">
      {props.name === 'play' && (
        <path d="M4.5 2.75v10.5L13 8z" fill="currentColor" />
      )}
      {props.name === 'pause' && (
        <path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" />
      )}
      {props.name === 'stop' && (
        <rect
          x="3.5"
          y="3.5"
          width="9"
          height="9"
          rx="1.5"
          fill="currentColor"
        />
      )}
      {props.name === 'retry' && (
        <path
          d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      )}
      {props.name === 'ear' && (
        <path
          d="M5 6a3.5 3.5 0 1 1 6 2.4c-.9.9-1.5 1.4-1.5 2.6A2 2 0 0 1 6 12"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      )}
      {(props.name === 'volume' || props.name === 'mute') && (
        <path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" fill="currentColor" />
      )}
      {props.name === 'volume' && (
        <path
          d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.25 3.5a6.25 6.25 0 0 1 0 9"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
      )}
      {props.name === 'mute' && (
        <path
          d="M10.75 6l3.5 4M14.25 6l-3.5 4"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        />
      )}
      {props.name === 'book' && (
        <path
          d="M2.5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 0-1.5-1.5h-4zM13.5 3.5h-4A1.5 1.5 0 0 0 8 5v8a1.5 1.5 0 0 1 1.5-1.5h4z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linejoin="round"
        />
      )}
    </svg>
  );
}

export const FREQUENCY_TICKS = [
  { at: 0, label: '20' },
  ...[125, 500, 2_000, 8_000].map(hz => ({
    at: Math.log(hz / 20) / Math.log(22_000 / 20),
    label: hz < 1_000 ? String(hz) : `${hz / 1_000}к`,
  })),
  { at: 1, label: '22к' },
  ...[40, 80, 250, 1_000, 4_000, 16_000].map(hz => ({
    at: Math.log(hz / 20) / Math.log(22_000 / 20),
  })),
];
