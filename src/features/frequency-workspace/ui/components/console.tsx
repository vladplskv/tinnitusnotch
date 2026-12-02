/*
 * The console modules under the graph: frequency, therapy sound and, for
 * De-correlating AM, the three preparation steps. While an AM hearing check
 * runs it takes the place of the modules until it is closed.
 */
import {
  HEARING_CORRECTIONS,
  type HearingCorrectionId,
} from '../../model/types';
import { getActiveBandStatus } from '../../playback/dsp/active-band';
import {
  CR_MAX_TINNITUS_FREQUENCY_HZ,
  CR_MIN_TINNITUS_FREQUENCY_HZ,
  MIN_CR_NOISE_LEVEL,
  clampCRTinnitusFrequency,
  getCRToneFrequenciesHz,
  isCRTinnitusFrequency,
} from '../../model/cr-neuromodulation';
import {
  FILTER_COPY,
  HEARING_CORRECTION_COPY,
  formatHz,
  formatHzNumber,
} from '../format';
import { Toggle } from '@ui-sdk/solid/toggle';
import {
  For,
  createMemo,
  Match,
  Show,
  Switch,
  type ComponentProps,
  type ParentProps,
} from 'solid-js';
import {
  AmBand,
  HearingCheckPanel,
  type HearingWorkspaceProps,
} from './hearing-check';
import {
  Fader,
  FrequencyNudges,
  haptic,
  ListenKey,
  Rocker,
  createFrequencyControl,
  FrequencyFader,
  displayedFrequency,
  createSteppedFader,
  octaveText,
  qFromWidth,
  qFromWidthInput,
  widthFromQ,
  type WorkspaceProps,
} from './controls';
import { SpectrumStage } from './spectrum-stage';

function ModulePanel(
  props: ParentProps<{
    id: 'freq' | 'sound' | 'hear' | 'am' | 'cr';
    title: string;
  }>,
) {
  const paired = props.id === 'freq' || props.id === 'sound';
  const panelClass = paired
    ? `fw-${props.id} flex flex-col [&>:last-child]:mt-auto`
    : props.id === 'hear'
      ? 'fw-hearing-run grid'
      : 'col-span-full grid';
  const headingId = `fw-${props.id}-title`;
  return (
    <section
      class={`fw-module phone:rounded-[1.5rem] phone:px-5 phone:pt-[1.125rem] min-w-0 [align-content:start] gap-4 rounded-[1.25rem] px-[1.125rem] pt-3.5 pb-5 ${panelClass}`}
      data-module={paired ? props.id : undefined}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} class="fw-caption font-medium">
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

export function ConsoleModules(props: HearingWorkspaceProps) {
  return (
    <>
      <section
        class="fw-module fw-screen phone:rounded-[1.5rem] grid min-w-0 [align-content:start] gap-2 rounded-[1.25rem] p-2"
        aria-label="Спектр"
      >
        <div class="fw-stage-row phone:grid-cols-[1fr] mt-4 grid grid-cols-1 gap-4">
          <SpectrumStage {...props} />
        </div>
      </section>
      <Show
        when={props.check.index() === null}
        fallback={
          <ModulePanel id="hear" title="Проверка слуха">
            <HearingCheckPanel {...props} layout="strip" />
          </ModulePanel>
        }
      >
        <div class="fw-grid compact:[&>.fw-freq]:col-span-full phone:gap-6 compact:grid-cols-[1fr] grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3.5">
          <FrequencyModule {...props} />
          <SoundModule {...props} />
          <Show when={props.session.selectedFilterId === 'decorrelating-am'}>
            <AmModule {...props} />
          </Show>
          <Show when={props.session.selectedFilterId === 'cr-neuromodulation'}>
            <CRModule {...props} />
          </Show>
        </div>
      </Show>
    </>
  );
}

function FrequencyModule(props: WorkspaceProps) {
  const limiter = createFrequencyControl(props.dispatch);
  const caps = () => props.snapshot.capabilities;
  return (
    <ModulePanel id="freq" title="Частота">
      <FrequencyNudges {...props} onCommit={limiter.commit} />
      <FrequencyFader {...props} limiter={limiter} />
      <div class="fw-freq__keys phone:grid-cols-[1fr] grid grid-cols-2 gap-3">
        <ListenKey class="fw-console-listen" {...props} />
        <Rocker
          label="Характер шума"
          value={props.session.tinnitusMatch.type}
          disabled={!caps().canEdit}
          options={[
            { value: 'tone', label: 'Тон', hint: 'писк, звон' },
            { value: 'noise', label: 'Шум', hint: 'шипение, гул' },
          ]}
          onChange={value =>
            props.dispatch({ type: 'set-tinnitus-type', value })
          }
        />
      </div>
    </ModulePanel>
  );
}

function SoundModule(props: WorkspaceProps) {
  const caps = () => props.snapshot.capabilities;
  const filterId = () => props.session.selectedFilterId;
  const q = () => props.session.filterSettings['white-noise'].q;
  return (
    <ModulePanel id="sound" title="Звук терапии">
      <div class="fw-sound-choice">
        <Rocker
          label="Звук терапии"
          orientation="vertical"
          value={props.session.selectedFilterId}
          disabled={!caps().canEdit}
          options={props.snapshot.filters.map(filter => ({
            value: filter.id,
            label: FILTER_COPY[filter.id].name,
            hint: FILTER_COPY[filter.id].hint,
          }))}
          onChange={filterId =>
            props.dispatch({ type: 'select-filter', filterId })
          }
        />
      </div>
      <Show
        when={filterId() === 'white-noise'}
        fallback={FILTER_COPY[filterId()].notes.map(note => (
          <p class="fw-caption">{note}</p>
        ))}
      >
        <NotchWidthField
          q={q()}
          disabled={!caps().canEdit}
          onChange={value =>
            props.dispatch({ type: 'set-white-noise-q', value })
          }
        />
      </Show>
    </ModulePanel>
  );
}

function LabeledFader(
  props: ComponentProps<typeof Fader> & {
    caption?: string;
    readout?: string;
    hint?: string;
  },
) {
  return (
    <div class="grid justify-items-stretch gap-1.5">
      <p class="flex items-baseline justify-between gap-3">
        <span class="fw-caption">{props.caption ?? props.label}</span>
        <span class="text-(length:--text-lg) font-medium tabular-nums">
          {props.readout ?? props.valueText}
        </span>
      </p>
      <Fader {...props} />
      <Show when={props.hint}>
        {hint => <p class="fw-caption">{hint()}</p>}
      </Show>
    </div>
  );
}

/** Notch width as a fader; the notch edges on the graph do the same. */
function NotchWidthField(props: {
  readonly q: number;
  readonly disabled: boolean;
  readonly onChange: (q: number) => void;
}) {
  const steps = createSteppedFader({
    current: () => props.q,
    fromInput: qFromWidthInput,
    toUnit: widthFromQ,
    preview: q => props.onChange(q),
    commit: q => props.onChange(q),
  });
  return (
    <LabeledFader
      hint="Ширину можно тянуть и прямо на графике, за белые края выреза."
      label="Ширина выреза"
      value={widthFromQ(props.q)}
      valueText={octaveText(steps.displayed())}
      formatValue={value => octaveText(qFromWidth(value))}
      detents={8}
      ticks={[
        { at: 0, label: 'узкий' },
        { at: 0.25 },
        { at: 0.5 },
        { at: 0.75 },
        { at: 1, label: 'широкий' },
      ]}
      disabled={props.disabled}
      onInput={steps.onInput}
      onCommit={steps.onCommit}
    />
  );
}

/* The noise level fader runs linearly in decibels against the tones. */
const CR_NOISE_FLOOR_DB = 20 * Math.log10(MIN_CR_NOISE_LEVEL);
const noiseDb = (level: number) => 20 * Math.log10(level);
const faderFromNoiseLevel = (level: number) =>
  1 - noiseDb(level) / CR_NOISE_FLOOR_DB;
const noiseLevelFromFader = (value: number) =>
  Math.round(10 ** (((1 - value) * CR_NOISE_FLOOR_DB) / 20) * 1_000) / 1_000;
const noiseText = (level: number) =>
  `${Math.round(noiseDb(level)).toString().replace('-', '−')} дБ`;

/**
 * CR settings on a full-width desk, like AM preparation: the tones (or why
 * there are none), the noise under them and, with noise on, its notch.
 */
function CRModule(props: WorkspaceProps) {
  const caps = () => props.snapshot.capabilities;
  /* While the fader is dragged the preview frequency is what sounds. */
  const frequencyHz = () => displayedFrequency(props);
  const inRange = () => isCRTinnitusFrequency(frequencyHz());
  /* Outside the range running tones hold at the nearest edge. */
  const soundingHz = () => clampCRTinnitusFrequency(frequencyHz());
  const sounding = () =>
    props.snapshot.playback.status === 'playing' ||
    props.snapshot.playback.status === 'paused';
  const cr = () => props.session.filterSettings['cr-neuromodulation'];
  const setLevel = (value: number) =>
    props.dispatch({
      type: 'set-cr-noise-level',
      value: Math.max(MIN_CR_NOISE_LEVEL, noiseLevelFromFader(value)),
    });
  return (
    <ModulePanel id="cr" title="CR-тоны">
      <div class="fw-cr__columns grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-6 gap-y-5 [--column-gap:1rem]">
        <div>
          <Show when={!inRange()}>
            <p class="fw-caption" role="status">
              CR-тоны работают с частотой от{' '}
              {formatHz(CR_MIN_TINNITUS_FREQUENCY_HZ)} до{' '}
              {formatHz(CR_MAX_TINNITUS_FREQUENCY_HZ)}, сейчас{' '}
              {formatHz(frequencyHz())}.{' '}
              <Switch fallback="Запуск недоступен.">
                <Match when={props.snapshot.playback.status === 'playing'}>
                  Тоны звучат как для {formatHz(soundingHz())}.
                </Match>
                <Match when={props.snapshot.playback.status === 'paused'}>
                  Когда продолжите, тоны прозвучат как для{' '}
                  {formatHz(soundingHz())}.
                </Match>
              </Switch>{' '}
              Подберите частоту в модуле «Частота» или выберите другой звук.
            </p>
          </Show>
          <Show when={inRange() || sounding()}>
            <div class="grid justify-items-stretch gap-1.5">
              <p class="flex items-baseline justify-between gap-3">
                <span class="fw-caption">Тоны, Гц</span>
              </p>
              <p class="fw-cr__tones grid grid-cols-4 gap-2 text-(length:--text-lg) font-medium whitespace-nowrap tabular-nums">
                <For each={getCRToneFrequenciesHz(soundingHz())}>
                  {toneHz => <span>{formatHzNumber(toneHz)}</span>}
                </For>
              </p>
            </div>
          </Show>
          <p class="fw-caption">
            Тоны звучат в случайном порядке: три такта по четыре тона, затем два
            такта без тонов. Их громкость должна быть равна громкости шума в
            ушах: она задаётся регулятором плеера, как при подборе частоты.
          </p>
        </div>
        <div>
          <Rocker
            label="Белый шум под тонами"
            value={cr().notchedNoise ? 'mix' : 'tones'}
            disabled={!caps().canEdit}
            options={[
              { value: 'tones', label: 'Только тоны' },
              { value: 'mix', label: 'Тоны + шум', hint: 'шум с вырезом' },
            ]}
            onChange={value =>
              props.dispatch({
                type: 'set-cr-notched-noise',
                value: value === 'mix',
              })
            }
          />
          <Show when={cr().notchedNoise}>
            <LabeledFader
              caption="Громкость шума"
              readout={noiseText(cr().noiseLevel)}
              label="Громкость шума относительно тонов"
              value={faderFromNoiseLevel(cr().noiseLevel)}
              valueText={`${noiseText(cr().noiseLevel)} относительно тонов`}
              formatValue={value =>
                `${noiseText(Math.max(MIN_CR_NOISE_LEVEL, noiseLevelFromFader(value)))} относительно тонов`
              }
              detents={6}
              ticks={[
                { at: 0, label: 'тише' },
                { at: 0.5 },
                { at: 1, label: 'как тоны' },
              ]}
              fill
              disabled={!caps().canEdit}
              onInput={setLevel}
              onCommit={setLevel}
            />
          </Show>
        </div>
        <Show when={cr().notchedNoise}>
          <div>
            <NotchWidthField
              q={cr().notchQ}
              disabled={!caps().canEdit}
              onChange={value =>
                props.dispatch({ type: 'set-cr-notch-q', value })
              }
            />
          </div>
        </Show>
      </div>
    </ModulePanel>
  );
}

function AmStepTitle(props: { done: boolean; title: string }) {
  return (
    <p class="fw-am-step-title flex items-center gap-2 text-(length:--text-sm) font-semibold">
      <span class="fw-led" data-on={props.done ? 'true' : undefined} />
      {props.title}
    </p>
  );
}

function AmModule(props: HearingWorkspaceProps) {
  const caps = () => props.snapshot.capabilities;
  const am = () => props.session.filterSettings['decorrelating-am'];
  /* The 17-tone sequence of this profile is playing right now. */
  const sounding = (id: HearingCorrectionId) => {
    const playback = props.snapshot.playback;
    return (
      (playback.status === 'previewing' || playback.status === 'starting') &&
      playback.source.kind === 'hearing-correction-preview' &&
      playback.source.hearingCorrection === id
    );
  };
  const band = createMemo(() => getActiveBandStatus(props.session));
  return (
    <ModulePanel id="am" title="Подготовка АМ">
      <div class="fw-am__steps compact:grid-cols-[1fr] grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)] gap-x-6 gap-y-5 [--column-gap:0.625rem]">
        <div>
          <AmStepTitle
            done={band().confirmed && !band().blocked}
            title="1. Рабочая полоса"
          />
          <AmBand {...props} band={band()} />
        </div>
        <div class="fw-hear-entry">
          <AmStepTitle
            done={props.check.complete()}
            title="2. Проверка слуха"
          />
          <HearingCheckPanel {...props} />
        </div>
        <div>
          <AmStepTitle
            done={am().hearingCorrection !== null}
            title="3. Коррекция"
          />
          <p class="fw-caption">
            Коррекция делает высокие частоты громче, если вы слышите их хуже.
            Нажмите вариант, чтобы услышать 17 тонов, и выберите тот, где они
            звучат одинаково громко. Повторное нажатие останавливает звук.
          </p>
          <div class="grid grid-cols-2 gap-2">
            {HEARING_CORRECTIONS.map(id => {
              const selected = () => am().hearingCorrection === id;
              const playing = () => sounding(id);
              return (
                <Toggle
                  class="fw-hold fw-correction"
                  data-active={selected() ? 'true' : undefined}
                  data-playing={playing() ? 'true' : undefined}
                  pressed={selected()}
                  disabled={!caps().canEdit}
                  onPressedChange={(_pressed, details) => {
                    haptic(12);
                    if (selected()) {
                      details.cancel();
                      if (playing()) {
                        props.dispatch({ type: 'stop-playback' });
                        return;
                      }
                    } else {
                      props.dispatch({
                        type: 'set-hearing-correction',
                        value: id,
                      });
                    }
                    props.dispatch({
                      type: 'preview-hearing-correction',
                      value: id,
                    });
                  }}
                >
                  <span
                    class="fw-led"
                    data-on={
                      playing() ? 'breathe' : selected() ? 'true' : undefined
                    }
                  />
                  <span class="fw-correction__text grid justify-items-start text-left leading-[1.15]">
                    <span>{HEARING_CORRECTION_COPY[id].name}</span>
                    <small>
                      {playing() ? 'звучит' : HEARING_CORRECTION_COPY[id].gain}
                    </small>
                  </span>
                </Toggle>
              );
            })}
          </div>
        </div>
      </div>
    </ModulePanel>
  );
}
