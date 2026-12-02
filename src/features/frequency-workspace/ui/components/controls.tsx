import type {
  FrequencyWorkspace,
  TherapyFilterDescription,
  TherapyPlaybackSnapshot,
  TherapySession,
  WorkspaceIntent,
  WorkspaceSnapshot,
} from '../../index';
import { frequencyPosition } from '../../visualization/frequency-scale';
import { notchEdges } from '../../visualization/overlays';
import {
  MIN_WHITE_NOISE_Q as MIN_Q,
  MAX_WHITE_NOISE_Q as MAX_Q,
} from '../../model/session';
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
import { For, Show, createSignal, onCleanup } from 'solid-js';

export interface WorkspaceProps {
  readonly snapshot: WorkspaceSnapshot;
  readonly session: TherapySession;
  readonly selectedFilter: TherapyFilterDescription;
  readonly dispatch: FrequencyWorkspace['dispatch'];
  readonly readSpectrum: FrequencyWorkspace['readSpectrum'];
}

export type SessionProps = Pick<
  WorkspaceProps,
  'session' | 'snapshot' | 'dispatch'
>;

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

export const displayedFrequency = (
  props: Pick<WorkspaceProps, 'session' | 'snapshot'>,
) =>
  props.snapshot.previewFrequencyHz ?? props.session.tinnitusMatch.frequencyHz;

export function arrowStep(key: string) {
  if (key === 'ArrowRight' || key === 'ArrowUp') return 1;
  if (key === 'ArrowLeft' || key === 'ArrowDown') return -1;
  return 0;
}

export function isHorizontalDrag(start: PointerEvent, event: PointerEvent) {
  const dx = Math.abs(event.clientX - start.clientX);
  return dx > 8 && dx > Math.abs(event.clientY - start.clientY);
}

function notchOctaves(q: number): number {
  const { fromHz, toHz } = notchEdges(1, q);
  return Math.log2(toHz / fromHz);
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

const octaveFormatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const octaveText = (q: number) =>
  `${octaveFormatter.format(notchOctaves(q))} окт.`;

const transportActions = {
  pause: { label: 'Пауза', type: 'pause-therapy' },
  continue: { label: 'Продолжить', type: 'continue-therapy' },
  retry: { label: 'Повторить', type: 'retry-playback' },
  start: { label: 'Начать терапию', type: 'start-therapy' },
} as const;

export function transportAction(snapshot: WorkspaceSnapshot) {
  const { canPause, canContinue, canStart } = snapshot.capabilities;
  let state: keyof typeof transportActions = 'start';
  if (canPause) state = 'pause';
  else if (canContinue) state = 'continue';
  else if (snapshot.playback.status === 'error') state = 'retry';
  const { label, type } = transportActions[state];
  return {
    state,
    label,
    intent: state === 'start' && !canStart ? null : { type },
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

function directionOf(value: number, previous = 0): -1 | 0 | 1 {
  if (value > previous) return 1;
  return value < previous ? -1 : 0;
}

export function Fader(props: FaderProps) {
  const resolution = () => props.resolution ?? 100;
  const toRaw = (unit: number) => Math.round(clamp01(unit) * resolution());
  const toUnit = (raw: number) => clamp01(raw / resolution());
  const currentRaw = () => toRaw(props.value);
  const controller = createSliderController<number>();
  type Edit = {
    owner: 'pointer' | 'step-key';
    start: number;
    raw: number;
    pointerId: number | null;
  };
  const [edit, setEdit] = createSignal<Edit | null>(null);
  const [touchDragging, setTouchDragging] = createSignal(false);
  const displayedRaw = () => edit()?.raw ?? currentRaw();
  let trackElement: HTMLDivElement | undefined;
  let lastDetent = -1;
  let lastTouchRaw = Number.NaN;
  let applyingTouchValue = false;
  let disposed = false;
  let touchPointer: {
    readonly press: PointerEvent;
    readonly startRaw: number;
    readonly offset: number;
  } | null = null;

  const endInteraction = (owner: Edit['owner']) => {
    const current = edit();
    if (disposed || current?.owner !== owner) return;
    setEdit(null);
    if (current.start === current.raw && props.onCancel) props.onCancel();
    else props.onCommit(toUnit(current.raw));
  };

  const scheduleKeyEnd = () => {
    if (edit()?.owner !== 'step-key') return;
    queueMicrotask(() => endInteraction('step-key'));
  };

  // The SDK commits on document. A release that returns to the starting value still ends our draft.
  const releaseEvents = new AbortController();
  const finishPointer = (event: PointerEvent) => {
    const current = edit();
    if (
      current?.owner === 'pointer' &&
      (current.pointerId === null || current.pointerId === event.pointerId)
    ) {
      endInteraction('pointer');
    }
  };
  if (typeof window !== 'undefined') {
    for (const type of ['pointerup', 'pointercancel'] as const)
      window.addEventListener(type, finishPointer, {
        signal: releaseEvents.signal,
      });
  }
  onCleanup(() => {
    disposed = true;
    releaseEvents.abort();
  });

  const applyTouchValue = (raw: number) => {
    if (raw === lastTouchRaw) return;
    lastTouchRaw = raw;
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

  const isPointerReason = (reason: string) =>
    reason === 'drag' || reason === 'track-press';

  const conflictsWithOwner = (reason: string) => {
    const owner = edit()?.owner;
    const keyOrAdjustment =
      reason === 'step-key' || reason === 'accessibility-adjust';
    if (touchDragging()) return keyOrAdjustment || isPointerReason(reason);
    if (owner === 'pointer') return keyOrAdjustment;
    if (owner === 'step-key') {
      return (
        isPointerReason(reason) ||
        reason === 'accessibility-adjust' ||
        (reason === 'imperative' && applyingTouchValue)
      );
    }
    return false;
  };

  const finishTouch = (event: PointerEvent) => {
    if (!touchPointer || touchPointer.press.pointerId !== event.pointerId)
      return;
    const { startRaw, offset } = touchPointer;
    touchPointer = null;
    if (!touchDragging()) return;
    setTouchDragging(false);
    if (edit() !== null) return;
    const raw = touchRawAt(event.clientX, offset);
    if (raw === startRaw && props.onCancel) {
      props.onCancel();
      return;
    }
    applyTouchValue(raw);
    props.onCommit(toUnit(raw));
  };

  return (
    <Slider
      class="fw-fader relative grid min-w-0 cursor-pointer select-none"
      data-fill={props.fill ? 'true' : undefined}
      controller={controller}
      min={0}
      max={resolution()}
      step={1}
      value={displayedRaw()}
      disabled={props.disabled}
      format={raw =>
        edit()?.owner === 'step-key' || raw === currentRaw()
          ? props.valueText
          : (props.formatValue?.(toUnit(raw)) ?? props.valueText)
      }
      onValueChange={(raw, details) => {
        if (conflictsWithOwner(details.reason)) return details.cancel();
        if (!applyingTouchValue && !touchDragging()) touchPointer = null;
        const prev = controller.getValue() ?? displayedRaw();
        const unit = toUnit(raw);
        buzzDetent(unit);
        const { reason } = details;
        const stepped =
          reason === 'step-key' || reason === 'accessibility-adjust';
        const resolved = props.onInput(
          unit,
          stepped ? directionOf(raw, prev) : 0,
        );
        if (isPointerReason(reason) || reason === 'step-key') {
          const owner = reason === 'step-key' ? reason : 'pointer';
          setEdit({
            owner,
            pointerId:
              details.event instanceof PointerEvent
                ? details.event.pointerId
                : (edit()?.pointerId ?? null),
            start: edit()?.start ?? prev,
            raw:
              owner === 'step-key' && typeof resolved === 'number'
                ? toRaw(resolved)
                : raw,
          });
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
        setEdit(null);
        if (details.reason === 'accessibility-adjust') return;
        props.onCommit(toUnit(raw));
      }}
    >
      <SliderControl
        class="fw-fader__control relative flex w-full touch-pan-y items-center"
        render={controlProps => <div {...controlProps} style={undefined} />}
        onKeyUp={event => {
          if (SLIDER_STEP_KEYS.has(event.key)) scheduleKeyEnd();
        }}
        onFocusOut={scheduleKeyEnd}
        onPointerDown={event => {
          if (props.disabled || event.button !== 0) return;
          if (event.pointerType === 'mouse') {
            if (touchDragging() || edit()?.owner === 'step-key') {
              event.preventDefault();
            }
            return;
          }
          // Skip immediate press-to-seek on touch so vertical swipes still scroll the page.
          event.preventDefault();
          if (touchPointer || edit() !== null) return;
          const startRaw = currentRaw();
          const pressedThumb =
            event.target instanceof Element &&
            event.target.closest('[data-slot="slider-thumb"]') !== null;
          touchPointer = {
            press: event,
            startRaw,
            offset: pressedThumb ? unclampedRawAt(event.clientX) - startRaw : 0,
          };
          lastTouchRaw = Number.NaN;
        }}
        onPointerMove={event => {
          if (!touchPointer || touchPointer.press.pointerId !== event.pointerId)
            return;
          if (edit() !== null) {
            touchPointer = null;
            setTouchDragging(false);
            return;
          }
          if (!touchDragging()) {
            if (currentRaw() !== touchPointer.startRaw) {
              touchPointer = null;
              return;
            }
            if (!isHorizontalDrag(touchPointer.press, event)) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget
              .querySelector<HTMLElement>('[data-slot="slider-thumb-input"]')
              ?.focus({ preventScroll: true });
            setTouchDragging(true);
          }
          event.preventDefault();
          applyTouchValue(touchRawAt(event.clientX, touchPointer.offset));
        }}
        onPointerUp={finishTouch}
        onPointerCancel={finishTouch}
      >
        <div
          class="fw-fader__scale pointer-events-none absolute"
          aria-hidden="true"
        >
          <For each={props.ticks ?? []}>
            {tick => (
              <>
                <span
                  class="fw-fader__tick absolute w-px"
                  data-major={tick.label ? 'true' : undefined}
                  style={{ '--at': String(tick.at) }}
                />
                <Show when={tick.label}>
                  <span
                    class="fw-fader__label absolute top-0 text-[0.6875rem] leading-none whitespace-nowrap text-(--mute)"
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

export const OCTAVE_NUDGES = [
  { label: '«', title: 'Октавой ниже', ratio: 0.5 },
  { label: '»', title: 'Октавой выше', ratio: 2 },
] as const;

const NUDGES = [
  OCTAVE_NUDGES[0],
  { label: '‹', title: 'Полутоном ниже', ratio: 2 ** (-1 / 12) },
  { label: '›', title: 'Полутоном выше', ratio: 2 ** (1 / 12) },
  OCTAVE_NUDGES[1],
];

export function FrequencyNudges(
  props: SessionProps & {
    readonly onCommit: (frequencyHz: number) => void;
  },
) {
  return (
    <div
      class="fw-nudges grid grid-cols-[repeat(4,minmax(2.75rem,1fr))] gap-1.5"
      role="group"
      aria-label="Шаг частоты"
    >
      {NUDGES.map(nudge => (
        <Button
          class="fw-key fw-key--square"
          title={nudge.title}
          aria-label={nudge.title}
          disabled={!props.snapshot.capabilities.canEdit}
          onClick={() => {
            haptic(8);
            props.onCommit(
              clampHz(props.session.tinnitusMatch.frequencyHz * nudge.ratio),
            );
          }}
        >
          {nudge.label}
        </Button>
      ))}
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

export function createSteppedFader(options: {
  current: () => number;
  fromInput: (current: number, unit: number, direction: -1 | 0 | 1) => number;
  toUnit: (value: number) => number;
  preview: (value: number) => void;
  commit: (value: number) => void;
}) {
  const [stepped, setStepped] = createSignal<number | null>(null);
  // Key repeats may arrive before Solid publishes the previous step.
  let pending: number | null = null;
  const setPending = (next: number | null) => {
    pending = next;
    setStepped(next);
  };
  return {
    displayed: () => stepped() ?? options.current(),
    clear: () => setPending(null),
    onInput(unit: number, direction: -1 | 0 | 1 = 0) {
      const current =
        direction === 0 ? options.current() : (pending ?? options.current());
      const next = options.fromInput(current, unit, direction);
      setPending(direction === 0 ? null : next);
      options.preview(next);
      return options.toUnit(next);
    },
    onCommit(unit: number) {
      const next = pending ?? options.fromInput(options.current(), unit, 0);
      setPending(null);
      options.commit(next);
    },
  };
}

export function FrequencyFader(
  props: WorkspaceProps & {
    limiter: ReturnType<typeof createFrequencyControl>;
  },
) {
  const steps = createSteppedFader({
    current: () => displayedFrequency(props),
    fromInput: frequencyFromFaderInput,
    toUnit: faderFromHz,
    preview: hz => props.limiter.preview(hz),
    commit: hz => props.limiter.commit(hz),
  });
  return (
    <Fader
      label="Частота шума в ушах"
      value={faderFromHz(displayedFrequency(props))}
      valueText={formatHzShort(steps.displayed())}
      formatValue={value => formatHzShort(hzFromFader(value))}
      resolution={1_000}
      detents={10}
      ticks={FREQUENCY_TICKS}
      disabled={!props.snapshot.capabilities.canEdit}
      onInput={steps.onInput}
      onCommit={steps.onCommit}
      onCancel={() => {
        steps.clear();
        props.limiter.dispose();
        if (props.snapshot.previewFrequencyHz !== null) {
          props.dispatch({ type: 'cancel-frequency-preview' });
        }
      }}
    />
  );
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
      <For each={props.options} keyed={option => option.value}>
        {option => (
          <SegmentedControlItem
            value={option().value}
            class="fw-rocker__side relative grid min-h-12 flex-[1_1_0] place-content-center rounded-[0.55rem] pt-2 pr-3 pb-2 pl-5 text-center"
          >
            <span class="fw-rocker__label">{option().label}</span>
            <Show when={option().hint}>
              <span class="text-muted-foreground text-[0.75rem]">
                {option().hint}
              </span>
            </Show>
          </SegmentedControlItem>
        )}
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
        setDirection(directionOf(dx));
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
        const step = arrowStep(event.key);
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
      <span
        class="fw-listen__arrow mx-auto px-1 text-[1.25rem] leading-none"
        data-side="low"
        aria-hidden="true"
      >
        ‹
      </span>
      <span class="fw-led" />
      <span class="fw-listen__text grid min-w-0 leading-[1.2]">
        <span>Слушать</span>
        <small>
          {held()
            ? formatHzShort(displayedFrequency(props))
            : 'держите и ведите в сторону'}
        </small>
      </span>
      <span
        class="fw-listen__arrow mx-auto px-1 text-[1.25rem] leading-none"
        data-side="high"
        aria-hidden="true"
      >
        ›
      </span>
    </Button>
  );
}

const glyphs = {
  play: () => <path d="M4.5 2.75v10.5L13 8z" fill="currentColor" />,
  pause: () => <path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" />,
  stop: () => (
    <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" />
  ),
  retry: () => (
    <path
      d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  ),
  volume: () =>
    speaker('M10.5 5.5a3.5 3.5 0 0 1 0 5M12.25 3.5a6.25 6.25 0 0 1 0 9'),
  mute: () => speaker('M10.75 6l3.5 4M14.25 6l-3.5 4'),
};

function speaker(mark: string) {
  return (
    <>
      <path d="M2.5 6h2.5l3.5-3v10L5 10H2.5z" fill="currentColor" />
      <path
        d={mark}
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
      />
    </>
  );
}

export function Glyph(props: { readonly name: keyof typeof glyphs }) {
  return (
    <svg
      class="fw-glyph size-4 flex-none"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      {glyphs[props.name]()}
    </svg>
  );
}

export const FREQUENCY_TICKS = [
  { at: 0, label: '20' },
  ...[125, 500, 2_000, 8_000].map(hz => ({
    at: frequencyPosition(hz, 1),
    label: hz < 1_000 ? String(hz) : `${hz / 1_000}к`,
  })),
  { at: 1, label: '22к' },
  ...[40, 80, 250, 1_000, 4_000, 16_000].map(hz => ({
    at: frequencyPosition(hz, 1),
  })),
];
