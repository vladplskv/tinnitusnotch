import { isCRTinnitusFrequency } from '../../model/cr-neuromodulation';
import { FILTER_COPY, clampHz, formatHzShort } from '../format';
import { Button } from '@ui-sdk/solid/button';
import { Progress } from '@ui-sdk/solid/progress';
import { For, Show, createSignal } from 'solid-js';
import { FrequencyVisualization } from './frequency-visualization';
import { HearingCheckPanel, type HearingWorkspaceProps } from './hearing-check';
import {
  FrequencyNudges,
  ListenKey,
  OCTAVE_NUDGES,
  createFrequencyControl,
  FrequencyFader,
  haptic,
  type WorkspaceProps,
} from './controls';

const TIMBRE_CHOICES = [
  { value: 'tone', label: 'Писк или звон', hint: 'чистая высокая нота' },
  { value: 'noise', label: 'Шипение или гул', hint: 'как помехи в радио' },
] as const;

const COACH_STEPS = [
  {
    title: 'На что похож ваш шум в ушах?',
    hint: 'От ответа зависит пробный звук, с которым вы будете сравнивать.',
  },
  {
    title: 'Найдите высоту',
    hint: 'Убавьте системную громкость. Зажмите «Слушать» и, не отпуская, ведите палец в сторону, пока звук не станет похож на ваш. Кнопки ‹ и › сдвигают на полутон.',
  },
  {
    title: 'Проверьте октаву',
    hint: 'Тон легко спутать с тем же тоном вдвое выше или ниже. Сравните и оставьте самый похожий.',
  },
  { title: 'Чем заглушать шум?' },
  {
    title: 'Какие частоты вы слышите?',
    hint: 'АМ-терапии нужно знать, какие из 17 контрольных частот вы слышите. Прозвучат короткие тоны от 1 до 16 кГц, про каждый ответьте «Слышу» или «Не слышу».',
  },
  { title: 'Готово' },
];

export function Coach(
  props: HearingWorkspaceProps & { readonly onDone: () => void },
) {
  const [step, setStep] = createSignal(0);
  const limiter = createFrequencyControl(props.dispatch);
  const order = () =>
    props.session.selectedFilterId === 'decorrelating-am'
      ? [0, 1, 2, 3, 4, 5]
      : [0, 1, 2, 3, 5];
  const position = () => Math.max(0, order().indexOf(step()));
  const total = () => order().length;
  const next = () =>
    setStep(order()[Math.min(total() - 1, position() + 1)] ?? 5);
  const prompt = () => COACH_STEPS[step()]!;
  const hz = () => props.session.tinnitusMatch.frequencyHz;

  return (
    <div class="grid gap-5 pt-2">
      <Progress
        class="fw-coach__progress flex gap-1.5"
        value={position() + 1}
        min={1}
        max={total()}
        aria-label="Прогресс тренера"
        getValueLabel={(value, details) => `Вопрос ${value} из ${details.max}`}
      >
        <For each={Array.from({ length: total() }, (_, index) => index)}>
          {index => (
            <span
              class="data-[state=done]:bg-foreground h-[0.3rem] w-7 rounded-[999px] bg-[#2a2a27]"
              data-state={
                index < position()
                  ? 'done'
                  : index === position()
                    ? 'current'
                    : undefined
              }
            />
          )}
        </For>
      </Progress>
      <h2 class="fw-coach-question mt-2 text-[clamp(2rem,9vw,2.75rem)] leading-[1.02] font-medium tracking-[-0.035em]">
        {prompt().title}
      </h2>
      <Show when={prompt().hint}>
        {hint => <p class="text-muted-foreground">{hint()}</p>}
      </Show>

      <Show when={step() === 0}>
        <div class="grid gap-3">
          {TIMBRE_CHOICES.map(choice => (
            <Button
              class="fw-coach-answer"
              onClick={() => {
                haptic(12);
                props.dispatch({
                  type: 'set-tinnitus-type',
                  value: choice.value,
                });
                next();
              }}
            >
              <strong>{choice.label}</strong>
              <small>{choice.hint}</small>
            </Button>
          ))}
        </div>
      </Show>

      <Show when={step() === 1}>
        <div class="fw-coach-screen overflow-hidden rounded-[1rem]">
          <FrequencyVisualization {...props} />
        </div>
        <Tuner {...props} />
        <ListenKey class="fw-coach-listen" {...props} />
        <Button class="fw-key fw-key--ink fw-coach-next" onClick={next}>
          Похоже, дальше
        </Button>
      </Show>

      <Show when={step() === 2}>
        <div class="fw-coach-answers--row grid grid-cols-[1fr_1fr] gap-3">
          {OCTAVE_NUDGES.map(nudge => (
            <Button
              class="fw-coach-answer"
              onClick={() => {
                haptic(10);
                limiter.commit(clampHz(hz() * nudge.ratio));
              }}
            >
              <strong>{nudge.title}</strong>
              <small>{formatHzShort(hz() * nudge.ratio)}</small>
            </Button>
          ))}
        </div>
        <ListenKey class="fw-coach-listen" {...props} />
        <Button class="fw-key fw-key--ink fw-coach-next" onClick={next}>
          Оставить {formatHzShort(hz())}
        </Button>
      </Show>

      <Show when={step() === 4}>
        <HearingCheckPanel {...props} />
        <Button
          class="fw-key fw-key--ink fw-coach-next"
          onClick={() => {
            props.check.finish();
            next();
          }}
        >
          {props.check.complete() ? 'Дальше' : 'Позже'}
        </Button>
      </Show>

      <Show when={step() === 3}>
        <div class="grid gap-3">
          <For each={props.snapshot.filters}>
            {filter => (
              <Button
                class="fw-coach-answer"
                aria-pressed={
                  props.session.selectedFilterId === filter.id
                    ? 'true'
                    : 'false'
                }
                onClick={() => {
                  haptic(12);
                  props.dispatch({
                    type: 'select-filter',
                    filterId: filter.id,
                  });
                  setStep(filter.id === 'decorrelating-am' ? 4 : 5);
                }}
              >
                <strong>{FILTER_COPY[filter.id].name}</strong>
                <small>{FILTER_COPY[filter.id].description}</small>
              </Button>
            )}
          </For>
        </div>
      </Show>

      <Show when={step() === 5}>
        <p class="text-muted-foreground">
          Ваша частота {formatHzShort(hz())}, звук «
          {FILTER_COPY[props.session.selectedFilterId].name}».
          <Show
            when={
              props.session.selectedFilterId === 'cr-neuromodulation' &&
              !isCRTinnitusFrequency(hz())
            }
          >
            {' '}
            CR-тоны работают с частотой от 500 до 10&nbsp;000&nbsp;Гц, а ваша
            частота вне этого диапазона, поэтому запуск недоступен. Нажмите
            «Назад», чтобы выбрать другой звук, или измените частоту на пульте.
          </Show>
          <Show when={props.session.selectedFilterId === 'decorrelating-am'}>
            {' '}
            <Show
              when={props.check.complete()}
              fallback="На пульте осталось проверить слух на всех частотах и выбрать коррекцию."
            >
              На пульте осталось выбрать коррекцию.
            </Show>
          </Show>{' '}
          Всё остальное настраивается на пульте, тренер можно пройти заново в
          любой момент.
        </p>
        <Button
          class="fw-key fw-key--ink fw-coach-next"
          onClick={() => props.onDone()}
        >
          Открыть пульт
        </Button>
      </Show>

      <Show when={step() > 0}>
        <Button
          class="fw-coach__back text-muted-foreground [justify-self:start]"
          onClick={() => {
            props.check.finish();
            setStep(order()[Math.max(0, position() - 1)] ?? 0);
          }}
        >
          Назад
        </Button>
      </Show>
    </div>
  );
}

function Tuner(props: WorkspaceProps) {
  const limiter = createFrequencyControl(props.dispatch);
  return (
    <div class="mt-3 grid gap-3">
      <FrequencyFader {...props} limiter={limiter} />
      <FrequencyNudges {...props} onCommit={limiter.commit} />
    </div>
  );
}
