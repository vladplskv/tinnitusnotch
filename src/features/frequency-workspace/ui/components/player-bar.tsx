import { FILTER_COPY, formatHz } from '../format';
import { Button } from '@ui-sdk/solid/button';
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from '@ui-sdk/solid/slider';
import { Toggle, ToggleIcon } from '@ui-sdk/solid/toggle';
import { createSignal, onCleanup } from 'solid-js';
import { getActiveBandStatus } from '../../playback/dsp/active-band';
import { isCRTinnitusFrequency } from '../../model/cr-neuromodulation';
import {
  Glyph,
  haptic,
  playbackText,
  transportAction,
  type WorkspaceProps,
} from './controls';

const DEFAULT_UNMUTED_GAIN = 0.3;

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
};

export function PlayerBar(
  props: Omit<WorkspaceProps, 'readSpectrum' | 'selectedFilter'>,
) {
  const caps = () => props.snapshot.capabilities;
  const status = () => props.snapshot.playback.status;
  const amBlocked = () =>
    props.session.selectedFilterId === 'decorrelating-am' &&
    getActiveBandStatus(props.session).blocked;
  const crBlocked = () =>
    props.session.selectedFilterId === 'cr-neuromodulation' &&
    !isCRTinnitusFrequency(frequency());
  const blockedReason = () =>
    status() !== 'stopped'
      ? null
      : amBlocked()
        ? 'АМ: нет подходящей полосы'
        : crBlocked()
          ? 'CR: частота вне 500–10\u00a0000\u00a0Гц'
          : null;
  const action = () => {
    const next = transportAction(props.snapshot);
    return next.state === 'start' && amBlocked()
      ? { ...next, intent: null }
      : next;
  };
  const percent = () => Math.round(props.session.masterGain * 100);
  const frequency = () =>
    props.snapshot.previewFrequencyHz ??
    props.session.tinnitusMatch.frequencyHz;

  const [elapsed, setElapsed] = createSignal(0);
  const timer = window.setInterval(() => {
    if (status() === 'playing') setElapsed(value => value + 1);
    else if (status() === 'stopped' || status() === 'error') setElapsed(0);
  }, 1_000);
  onCleanup(() => window.clearInterval(timer));

  let unmutedGain = DEFAULT_UNMUTED_GAIN;
  const setGain = (value: number) =>
    props.dispatch({ type: 'set-master-gain', value });
  const setMuted = (muted: boolean) => {
    haptic(8);
    if (muted) {
      if (props.session.masterGain > 0) unmutedGain = props.session.masterGain;
      setGain(0);
    } else {
      setGain(unmutedGain || DEFAULT_UNMUTED_GAIN);
    }
  };

  return (
    <section class="fw-player" data-status={status()} aria-label="Плеер">
      <div class="fw-player__now">
        <span class="fw-player__art" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </span>
        <div class="fw-player__meta" role="status">
          <strong>{FILTER_COPY[props.session.selectedFilterId].name}</strong>
          <small data-wrap={blockedReason() ? 'true' : undefined}>
            {blockedReason() ??
              `${formatHz(frequency())} · ${
                action().intent === null && status() === 'stopped'
                  ? 'запуск после настройки'
                  : status() === 'playing'
                    ? 'идёт терапия'
                    : playbackText(props.session, props.snapshot.playback)
              }`}
          </small>
        </div>
      </div>

      <div class="fw-player__transport">
        <Button
          class="fw-player__key"
          aria-label="Стоп"
          title="Стоп"
          disabled={!caps().canStop}
          onClick={() => {
            haptic(10);
            props.dispatch({ type: 'stop-playback' });
          }}
        >
          <Glyph name="stop" />
        </Button>
        <Button
          class="fw-player__play"
          data-state={action().state}
          aria-label={action().label}
          title={
            action().intent === null
              ? 'Сначала закончите настройку'
              : action().label
          }
          disabled={action().intent === null}
          onClick={() => {
            const intent = action().intent;
            if (!intent) return;
            haptic(18);
            props.dispatch(intent);
          }}
        >
          <Glyph
            name={
              action().state === 'pause'
                ? 'pause'
                : action().state === 'retry'
                  ? 'retry'
                  : 'play'
            }
          />
        </Button>
        <span class="fw-player__time" aria-label="Время терапии">
          {clock(elapsed())}
        </span>
      </div>

      <div class="fw-player__volume">
        <Toggle
          class="fw-player__key"
          aria-label="Без звука"
          pressed={props.session.masterGain === 0}
          disabled={!caps().canEdit}
          onPressedChange={setMuted}
        >
          <ToggleIcon>
            <Glyph name={props.session.masterGain > 0 ? 'volume' : 'mute'} />
          </ToggleIcon>
        </Toggle>
        <Slider
          class="fw-player__gain"
          min={0}
          max={100}
          step={1}
          value={percent()}
          disabled={!caps().canEdit}
          format={value => `${value}%`}
          onValueChange={value => {
            if (value % 10 === 0) haptic(4);
            setGain(value / 100);
          }}
        >
          <SliderControl class="fw-player__gain-control">
            <SliderTrack class="fw-player__gain-track">
              <SliderIndicator class="fw-player__gain-indicator" />
              <SliderThumb
                class="fw-player__gain-thumb"
                aria-label="Громкость приложения"
              />
            </SliderTrack>
          </SliderControl>
          <SliderValue class="fw-player__percent">
            {() => String(percent())}
          </SliderValue>
        </Slider>
      </div>
    </section>
  );
}
