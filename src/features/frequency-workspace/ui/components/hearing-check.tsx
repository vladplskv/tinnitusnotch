/*
 * AM preparation. Hearing check: the 17 control frequencies are played one
 * by one and the user answers "слышу" or "не слышу" (set-audibility). Band
 * status: which band AM will modulate and whether it is confirmed. Both
 * matter only for De-correlating AM.
 *
 * The probe tone is a local Web Audio oscillator, not Therapy Playback:
 * the workspace has no intent for a short control-frequency probe. Starting
 * a probe stops any playback first, so the two never sound together.
 */
import type { ActiveBandStatus } from '../../playback/dsp/active-band';
import {
  formatBandHz,
  formatHz,
  formatHzNumber,
  hearingCheckLabel,
  formatHzShort,
} from '../format';
import { Button } from '@ui-sdk/solid/button';
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import { haptic, type SessionProps, type WorkspaceProps } from './controls';

/* ---------- Probe tone ---------- */

const BEEP_SECONDS = 0.38;
const GAP_SECONDS = 0.27;
const BEEPS = 3;
const RAMP_SECONDS = 0.02;
/** Same level as the hearing-correction preview, before the master gain. */
const PROBE_GAIN = 0.05;

function createProbeTone() {
  let context: AudioContext | null = null;
  let stopCurrent: (() => void) | null = null;
  let doneTimer = 0;
  const [playing, setPlaying] = createSignal(false);

  const stop = () => {
    window.clearTimeout(doneTimer);
    stopCurrent?.();
    stopCurrent = null;
    setPlaying(false);
  };

  /** Three short beeps at the frequency; call from a user gesture. */
  const play = (frequencyHz: number, masterGain: number) => {
    stop();
    context ??= new AudioContext();
    void context.resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.frequency.value = frequencyHz;
    envelope.gain.value = 0;
    const level = PROBE_GAIN * Math.max(0, Math.min(1, masterGain));
    for (let beep = 0; beep < BEEPS; beep += 1) {
      const start = now + 0.03 + beep * (BEEP_SECONDS + GAP_SECONDS);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(level, start + RAMP_SECONDS);
      envelope.gain.setValueAtTime(level, start + BEEP_SECONDS - RAMP_SECONDS);
      envelope.gain.linearRampToValueAtTime(0, start + BEEP_SECONDS);
    }
    const total = 0.03 + BEEPS * (BEEP_SECONDS + GAP_SECONDS);
    oscillator.connect(envelope).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + total);
    setPlaying(true);
    doneTimer = window.setTimeout(() => setPlaying(false), total * 1_000);
    const audio = context;
    stopCurrent = () => {
      const at = audio.currentTime;
      envelope.gain.cancelScheduledValues(at);
      envelope.gain.setTargetAtTime(0, at, 0.008);
      try {
        oscillator.stop(at + 0.05);
      } catch {
        /* already stopped */
      }
    };
  };

  onCleanup(() => {
    stop();
    void context?.close();
  });
  return { play, stop, playing };
}

/* ---------- Check controller ---------- */

export type HearingWorkspaceProps = WorkspaceProps & {
  readonly check: ReturnType<typeof createHearingCheck>;
};

/**
 * State of one hearing check run. Several views (a panel, dots on the
 * graph, a coach step) can share one controller.
 */
export function createHearingCheck(source: SessionProps) {
  const probe = createProbeTone();
  const [index, setIndex] = createSignal<number | null>(null);
  const entries = createMemo(() =>
    Object.entries(source.session.tinnitusMatch.audibilityByFrequencyHz)
      .map(([hz, value]) => ({ hz: Number(hz), value }))
      .filter(entry => Number.isFinite(entry.hz))
      .sort((left, right) => left.hz - right.hz),
  );
  const marked = () =>
    entries().filter(entry => entry.value !== 'unknown').length;
  const currentHz = () => {
    const at = index();
    return at === null ? null : (entries()[at]?.hz ?? null);
  };

  const sound = (at: number) => {
    const entry = entries()[at];
    if (!entry) return;
    if (source.snapshot.playback.status !== 'stopped')
      source.dispatch({ type: 'stop-playback' });
    probe.play(entry.hz, source.session.masterGain);
  };
  const go = (at: number | null) => {
    setIndex(at);
    if (at === null) probe.stop();
    else sound(at);
  };
  /* The check belongs to AM: leaving AM closes it. */
  createEffect(
    () => source.session.selectedFilterId,
    filterId => {
      if (filterId !== 'decorrelating-am') go(null);
    },
  );

  return {
    entries,
    marked,
    index,
    currentHz,
    complete: () => marked() === entries().length,
    playing: probe.playing,
    total: () => entries().length,
    /** Start at a given frequency, or at the first unanswered one. */
    start(at?: number) {
      haptic(10);
      go(
        at ??
          Math.max(
            0,
            entries().findIndex(entry => entry.value === 'unknown'),
          ),
      );
    },
    replay() {
      const at = index();
      if (at !== null) sound(at);
    },
    back() {
      const at = index();
      if (at !== null && at > 0) go(at - 1);
    },
    answer(value: 'audible' | 'inaudible') {
      const at = index();
      const entry = at === null ? undefined : entries()[at];
      if (at === null || !entry) return;
      haptic(value === 'audible' ? 14 : 8);
      source.dispatch({ type: 'set-audibility', frequencyHz: entry.hz, value });
      go(at + 1 < entries().length ? at + 1 : null);
    },
    finish() {
      go(null);
    },
  };
}

/* ---------- Panel ---------- */

const shortHz = (hz: number) =>
  hz < 1_000 ? String(hz) : `${(hz / 1_000).toLocaleString('ru-RU')}к`;

export function HearingFrequencies(
  props: HearingWorkspaceProps & { position?: (hz: number) => string },
) {
  return (
    <For each={props.check.entries()}>
      {(entry, at) => (
        <Button
          class={
            props.position
              ? 'fw-dot phone:-ml-1.5 phone:size-3 pointer-events-auto absolute top-0 -ml-[0.6875rem] size-5.5 cursor-pointer rounded-full p-0'
              : 'fw-hear__cell grid min-h-13 content-between justify-items-center rounded-[0.6rem] px-0 pt-2 pb-1.5'
          }
          style={
            props.position ? { left: props.position(entry.hz) } : undefined
          }
          title={props.position ? formatHzShort(entry.hz) : undefined}
          data-value={entry.value}
          data-current={props.check.index() === at() ? 'true' : undefined}
          disabled={!props.snapshot.capabilities.canEdit}
          aria-label={hearingCheckLabel(entry)}
          onClick={() => props.check.start(at())}
        >
          <Show when={!props.position}>
            <span class="fw-hear__mark size-2.5" />
            <span class="text-muted-foreground text-[0.6875rem] tabular-nums">
              {shortHz(entry.hz)}
            </span>
          </Show>
        </Button>
      )}
    </For>
  );
}

export function HearingCheckPanel(
  props: HearingWorkspaceProps & { layout?: 'panel' | 'strip' },
) {
  const check = props.check;
  const running = () => check.index() !== null;

  return (
    <div
      class={
        props.layout === 'strip'
          ? 'fw-hear @container/strip min-w-0'
          : 'fw-hear @container/panel min-w-0'
      }
      data-layout={props.layout ?? 'panel'}
      data-running={running() ? 'true' : undefined}
    >
      <div class="fw-hear__body grid gap-4 @min-[44rem]/panel:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)] @min-[44rem]/panel:[align-items:start] @min-[44rem]/panel:gap-6">
        <Show
          when={running()}
          fallback={
            <div class="fw-hear__intro flex flex-wrap items-center justify-between gap-x-5 gap-y-3 @min-[44rem]/panel:flex-col @min-[44rem]/panel:[align-items:start]">
              <p class="fw-hear__lede max-w-[40ch]">
                <Show
                  when={check.marked() > 0}
                  fallback="Прозвучат 17 коротких тонов от 1 до 16 кГц. Про каждый ответьте, слышите ли вы его."
                >
                  Проверено {check.marked()} из {check.total()}.
                  <Show when={!check.complete()}>
                    {' '}
                    Можно продолжить с первой непроверенной частоты.
                  </Show>
                </Show>{' '}
                Терапия остановится на время проверки.
              </p>
              <Button
                class="fw-key fw-key--ink fw-hear__start"
                disabled={!props.snapshot.capabilities.canEdit}
                onClick={() => check.start()}
              >
                {check.marked() === 0
                  ? 'Начать проверку'
                  : !check.complete()
                    ? 'Продолжить проверку'
                    : 'Пройти заново'}
              </Button>
            </div>
          }
        >
          <div
            class="fw-hear__run grid grid-cols-1 gap-3 @min-[40rem]/strip:grid-cols-[auto_minmax(14rem,1fr)_auto] @min-[40rem]/strip:items-center @min-[40rem]/strip:gap-x-5 @min-[40rem]/strip:gap-y-2"
            aria-live="polite"
            tabindex="-1"
            ref={element => queueMicrotask(() => element.focus())}
          >
            <p class="fw-caption fw-hear__count @min-[40rem]/strip:col-start-1">
              Тон {check.index()! + 1} из {check.total()}
            </p>
            <p class="fw-hear__hz flex items-baseline gap-2 text-(--amber) @min-[40rem]/strip:row-start-2">
              <span
                class="fw-led mr-1 self-center"
                data-on={check.playing() ? 'true' : undefined}
              />
              <span class="fw-digits text-[clamp(2.25rem,8vw,3rem)] leading-none">
                {formatHzNumber(check.currentHz() ?? 0)}
              </span>
              <small class="text-(length:--text-md)">Гц</small>
            </p>
            <div class="fw-hear__answers grid grid-cols-2 gap-2.5 @min-[40rem]/strip:col-start-2 @min-[40rem]/strip:[grid-row:1/3]">
              {(['audible', 'inaudible'] as const).map(answer => (
                <Button
                  class="fw-key fw-hear__answer"
                  data-answer={answer}
                  onClick={() => check.answer(answer)}
                >
                  {answer === 'audible' ? 'Слышу' : 'Не слышу'}
                </Button>
              ))}
            </div>
            <div class="fw-hear__tools flex flex-wrap items-center gap-2 @min-[40rem]/strip:col-start-3 @min-[40rem]/strip:[grid-row:1/3]">
              <Button class="fw-key fw-key--sm" onClick={check.replay}>
                Ещё раз
              </Button>
              <Button
                class="fw-key fw-key--sm"
                disabled={check.index() === 0}
                onClick={check.back}
              >
                Назад
              </Button>
              <Button class="fw-hear__stop ml-auto" onClick={check.finish}>
                Закончить
              </Button>
            </div>
          </div>
        </Show>
        <Show when={props.session.masterGain < 0.05}>
          <p class="fw-hear__warn col-span-full text-(length:--text-xs) text-(--danger)">
            Громкость приложения почти на нуле, тоны будет не слышно.
            <Show when={!running()}> Прибавьте её в плеере внизу.</Show>
          </p>
        </Show>

        <div
          class="fw-hear__cells grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5"
          role="group"
          aria-label="Слышимость частот"
        >
          <HearingFrequencies {...props} />
        </div>
      </div>
    </div>
  );
}

export function AmBand(props: SessionProps & { band: ActiveBandStatus }) {
  const state = () => props.band;
  return (
    <div
      class="fw-band flex flex-wrap items-start gap-x-3 gap-y-2 [&>.fw-key]:self-center"
      data-confirmed={
        state().confirmed && !state().blocked ? 'true' : undefined
      }
      data-blocked={state().blocked ? 'true' : undefined}
    >
      <div class="grid min-w-0 flex-[1_1_12rem] gap-0.5">
        <strong class="font-medium tabular-nums">
          {!state().confirmed
            ? 'не подтверждена'
            : state().blocked
              ? 'нет подходящей полосы'
              : formatBandHz(state().bandHz!)}
        </strong>
        <small>
          <Show when={state().confirmed && state().blocked}>
            В полосе {formatBandHz(state().primaryBandHz!)} есть частоты,
            которые вы не слышите, а запасной полосы для них нет. Перепроверьте
            эти частоты, выберите другую частоту или белый шум.
          </Show>
          <Show when={state().confirmed && state().fallback}>
            Основная полоса {formatBandHz(state().primaryBandHz!)} задевает
            частоты, которые вы не слышите, поэтому АМ возьмёт соседнюю.
          </Show>
          <Show
            when={state().confirmed && !state().blocked && !state().fallback}
          >
            Готовая полоса для контрольной частоты{' '}
            {formatHzShort(state().projectionHz)}, ближайшей к вашим{' '}
            {formatHz(props.session.tinnitusMatch.frequencyHz)}.
          </Show>
          <Show when={!state().confirmed}>
            АМ работает только с готовыми полосами шириной в октаву. Для ваших{' '}
            {formatHz(props.session.tinnitusMatch.frequencyHz)} ближайшая
            контрольная частота {formatHzShort(state().projectionHz)}, ей
            соответствует полоса {formatBandHz(state().primaryBandHz!)}
            <Show when={state().confirmedProjectionHz !== null}>
              {' '}
              (раньше была подтверждена{' '}
              {formatHzShort(state().confirmedProjectionHz!)})
            </Show>
            . Подтвердите её, иначе АМ не запустится. Ваша частота не изменится.
          </Show>
        </small>
      </div>
      <Show when={!state().confirmed}>
        <Button
          class="fw-key fw-key--sm"
          disabled={!props.snapshot.capabilities.canEdit}
          onClick={() =>
            props.dispatch({
              type: 'commit-frequency',
              frequencyHz: props.session.tinnitusMatch.frequencyHz,
            })
          }
        >
          Подтвердить полосу
        </Button>
      </Show>
    </div>
  );
}
