import type { TherapyPlaybackSnapshot } from '../../index';
import {
  createFrequencyControl,
  displayedFrequency,
  isHorizontalDrag,
  type WorkspaceProps,
} from './controls';
import { aggregateSpectrumByPixel } from '../../visualization/spectrum';
import { calculateCanvasSize } from '../../visualization/canvas-size';
import { frequencyAtPosition } from '../../visualization/frequency-scale';
import { getActiveBandStatus } from '../../playback/dsp/active-band';
import {
  getCRToneFrequenciesHz,
  isCRTinnitusFrequency,
} from '../../model/cr-neuromodulation';
import {
  FILTER_COPY,
  formatBandHz,
  formatHz,
  formatHzNumber,
  formatHzShort,
} from '../format';
import { buildVisualizationDescription } from '../../visualization/overlays';
import { drawFrequencyVisualization } from '../../visualization/renderer';
import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  type ParentProps,
} from 'solid-js';

export function FrequencyVisualization(props: ParentProps<WorkspaceProps>) {
  const limiter = createFrequencyControl(props.dispatch);
  let canvas: HTMLCanvasElement | undefined;
  const [failed, setFailed] = createSignal(false);
  const [reducedMotion, setReducedMotion] = createSignal(false);
  const session = createMemo(() => props.session);
  const playback = createMemo(() => props.snapshot.playback);
  const frequency = createMemo(() => displayedFrequency(props));
  const overlays = createMemo(() =>
    buildVisualizationDescription(session(), playback(), frequency()),
  );
  const effectSummary = createMemo(() => {
    if (session().selectedFilterId === 'white-noise') {
      return `вырез Q ${session().filterSettings['white-noise'].q.toFixed(1)}`;
    }
    if (session().selectedFilterId === 'cr-neuromodulation') {
      if (!isCRTinnitusFrequency(frequency())) {
        return 'частота вне диапазона CR';
      }
      const cr = session().filterSettings['cr-neuromodulation'];
      const tones = `тоны ${getCRToneFrequenciesHz(frequency()).map(formatHzShort).join(', ')}`;
      return cr.notchedNoise
        ? `${tones} + шум, вырез Q ${cr.notchQ.toFixed(1)}`
        : tones;
    }
    const activeBand = getActiveBandStatus(session());
    if (!activeBand.confirmed) return 'рабочая полоса не подтверждена';
    return activeBand.bandHz === null
      ? 'нет подходящей полосы'
      : `полоса ${formatBandHz(activeBand.bandHz)}`;
  });
  let refreshVisualization: (() => void) | null = null;

  createEffect(
    () => [
      session(),
      props.snapshot.previewFrequencyHz,
      playback().status,
      playback().source,
      reducedMotion(),
    ],
    () => refreshVisualization?.(),
  );

  onSettled(() => {
    const canvasElement = canvas;
    const containerElement = canvasElement?.parentElement;
    if (!containerElement || !canvasElement) return;

    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let animationFrame: number | null = null;
    let press: PointerEvent | null = null;
    let horizontal = false;
    let previousDescription = overlays();
    let transitionStartedAt = 0;

    const setMotionPreference = () => setReducedMotion(media.matches);

    const render = (includeSpectrum: boolean) => {
      try {
        const context = canvasElement.getContext('2d');
        if (!context) {
          throw new Error('Canvas 2D context unavailable');
        }

        const rect = containerElement.getBoundingClientRect();
        const size = calculateCanvasSize(
          rect.width,
          rect.height,
          window.devicePixelRatio,
        );
        if (
          canvasElement.width !== size.backingWidth ||
          canvasElement.height !== size.backingHeight
        ) {
          canvasElement.width = size.backingWidth;
          canvasElement.height = size.backingHeight;
        }
        context.setTransform(size.pixelRatio, 0, 0, size.pixelRatio, 0, 0);

        const metadata = playback().spectrum;
        let spectrum: Float32Array | null = null;
        if (includeSpectrum && isAudiblePlayback(playback())) {
          const bins = new Float32Array(metadata.fftSize / 2);
          const actualMetadata = props.readSpectrum(bins);
          spectrum = aggregateSpectrumByPixel(bins, {
            sampleRate: actualMetadata.sampleRate,
            fftSize: actualMetadata.fftSize,
            width: Math.max(1, Math.round(size.cssWidth)),
            minDecibels: actualMetadata.minDecibels,
          });
        }

        const description = overlays();
        const oldBand = previousDescription.bands[0];
        const newBand = description.bands[0];
        if (
          transitionStartedAt === 0 &&
          isAudiblePlayback(playback()) &&
          !reducedMotion() &&
          oldBand &&
          newBand &&
          (oldBand.fromHz !== newBand.fromHz || oldBand.toHz !== newBand.toHz)
        ) {
          transitionStartedAt = performance.now();
        }
        const transitionProgress = transitionStartedAt
          ? Math.min(1, (performance.now() - transitionStartedAt) / 300)
          : 1;

        drawFrequencyVisualization(context, {
          width: size.cssWidth,
          height: size.cssHeight,
          minDecibels: metadata.minDecibels,
          maxDecibels: metadata.maxDecibels,
          spectrum,
          description,
          previousDescription:
            transitionProgress < 1 ? previousDescription : null,
          transitionProgress,
        });
        if (transitionProgress >= 1) {
          previousDescription = description;
          transitionStartedAt = 0;
        }
        setFailed(false);
      } catch {
        stopAnimation();
        setFailed(true);
      }
    };

    const shouldAnimate = () =>
      !document.hidden && !reducedMotion() && isAudiblePlayback(playback());

    const animate = () => {
      animationFrame = null;
      if (!shouldAnimate()) return;
      render(true);
      animationFrame = requestAnimationFrame(animate);
    };

    function stopAnimation() {
      if (animationFrame !== null) cancelAnimationFrame(animationFrame);
      animationFrame = null;
    }

    const resizeObserver = new ResizeObserver(() => {
      if (!document.hidden) render(!reducedMotion());
    });
    resizeObserver.observe(containerElement);

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    refreshVisualization = () => {
      if (!document.hidden) render(true);
      stopAnimation();
      if (shouldAnimate() && !failed())
        animationFrame = requestAnimationFrame(animate);
    };
    document.addEventListener(
      'visibilitychange',
      refreshVisualization,
      options,
    );
    media.addEventListener('change', setMotionPreference, options);
    setMotionPreference();
    refreshVisualization();

    const selectFrequency = (clientX: number) => {
      const rect = containerElement.getBoundingClientRect();
      return Math.round(frequencyAtPosition(clientX - rect.left, rect.width));
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      press = event;
      horizontal = false;
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (press?.pointerId !== event.pointerId) return;
      if (!horizontal && isHorizontalDrag(press, event)) {
        horizontal = true;
        canvasElement.setPointerCapture(event.pointerId);
      }
      if (!horizontal) return;
      event.preventDefault();
      limiter.preview(selectFrequency(event.clientX));
    };
    const finishPointer = (event: PointerEvent) => {
      if (press?.pointerId !== event.pointerId) return;
      const released = event.type === 'pointerup';
      if (released || horizontal)
        limiter.commit(selectFrequency(event.clientX));
      if (released && canvasElement.hasPointerCapture(event.pointerId)) {
        canvasElement.releasePointerCapture(event.pointerId);
      }
      press = null;
    };
    canvasElement.addEventListener('pointerdown', handlePointerDown, options);
    canvasElement.addEventListener('pointermove', handlePointerMove, options);
    canvasElement.addEventListener('pointerup', finishPointer, options);
    canvasElement.addEventListener('pointercancel', finishPointer, options);

    return () => {
      refreshVisualization = null;
      stopAnimation();
      resizeObserver.disconnect();
      listeners.abort();
    };
  });

  return (
    <section
      class="fw-viz desktop:px-[1.125rem] desktop:pt-3.5 desktop:pb-3 narrow:rounded-[1.125rem] narrow:px-4 narrow:pt-4 narrow:pb-3 rounded-(--radius-screen) px-5 pt-5 pb-4"
      aria-labelledby="frequency-visualization-heading"
      data-playback={playback().status}
    >
      <div class="fw-viz__readout desktop:mb-2.5 desktop:items-center narrow:mb-3 mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2
            id="frequency-visualization-heading"
            class="fw-viz__label desktop:mb-0.5 desktop:text-(length:--text-xs) mb-1.5 text-(length:--text-sm) font-normal text-(--screen-mute)"
          >
            Ваша частота
          </h2>
          <p class="flex items-baseline gap-2.5 text-(--amber)">
            <span class="fw-viz__digits desktop:text-[2.75rem] fw-digits narrow:text-[3.25rem] text-[clamp(3.25rem,10vw,6.25rem)] leading-[0.88] tracking-[0.01em] tabular-nums">
              {formatHzNumber(frequency())}
            </span>
            <span class="text-(length:--text-lg) font-medium">Гц</span>
          </p>
        </div>
      </div>

      <div class="fw-viz__plot desktop:h-(--plot-height,8.5rem) relative h-(--plot-height,8.5rem) overflow-hidden rounded-xl bg-(--screen-plot) sm:h-(--plot-height,11rem)">
        <Show when={!failed()}>
          <canvas
            ref={element => {
              canvas = element;
            }}
            aria-hidden="true"
            class="block size-full cursor-ew-resize touch-pan-y"
          />
        </Show>
        <Show when={failed()}>
          <div
            class="fw-viz__fallback grid h-full place-items-center p-4 text-center text-(length:--text-sm) text-(--screen-mute)"
            role="status"
          >
            График недоступен в этом браузере. Подбор частоты и звук работают
            как обычно.
          </div>
        </Show>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-(length:--text-xs) text-(--screen-mute)">
        <span class="fw-legend fw-legend--tone inline-flex items-center gap-2 before:h-0.5 before:w-4 before:bg-(--amber)">
          ваша частота
        </span>
        <span class="fw-legend fw-legend--sound inline-flex items-center gap-2 before:h-0.5 before:w-4 before:bg-(--screen-ink)">
          звук терапии
        </span>
        <span class="fw-viz__drag-hint narrow:hidden ms-auto">
          Проведите по графику, чтобы выбрать частоту
        </span>
        <Show when={reducedMotion()}>
          <span>
            Анимация спектра выключена: в системе включено уменьшение движения.
          </span>
        </Show>
      </div>
      <p class="sr-only" aria-live="polite">
        Частота {formatHz(session().tinnitusMatch.frequencyHz)}.{' '}
        {FILTER_COPY[props.selectedFilter.id].name}. {effectSummary()}.{' '}
        {PLAYBACK_LABEL[playback().status]}.
      </p>
      {props.children}
    </section>
  );
}

function isAudiblePlayback(playback: TherapyPlaybackSnapshot): boolean {
  return playback.status === 'playing' || playback.status === 'previewing';
}

const PLAYBACK_LABEL: Record<TherapyPlaybackSnapshot['status'], string> = {
  stopped: 'Тишина',
  previewing: 'Звучит пробный звук',
  playing: 'Идёт терапия',
  paused: 'Пауза',
  starting: 'Запуск',
  stopping: 'Остановка',
  error: 'Ошибка воспроизведения',
};
