import { PLOT_TOP, PLOT_BOTTOM } from '../../visualization/renderer';
import { sessionNotch, notchEdges } from '../../visualization/overlays';
import { FrequencyVisualization } from './frequency-visualization';
import {
  frequencyAtPosition,
  frequencyPosition,
} from '../../visualization/frequency-scale';
import { Button } from '@ui-sdk/solid/button';
import { Show, createMemo } from 'solid-js';
import {
  HearingFrequencies,
  type HearingWorkspaceProps,
} from './hearing-check';
import {
  arrowStep,
  displayedFrequency,
  haptic,
  octaveText,
  qFromOctaves,
} from './controls';

export function SpectrumStage(props: HearingWorkspaceProps) {
  const notch = createMemo(() =>
    sessionNotch(props.session, displayedFrequency(props)),
  );
  const setQ = (value: number) =>
    props.dispatch({
      type:
        props.session.selectedFilterId === 'cr-neuromodulation'
          ? 'set-cr-notch-q'
          : 'set-white-noise-q',
      value,
    });
  const showDots = () =>
    props.session.selectedFilterId === 'decorrelating-am' &&
    props.check.index() !== null;

  const x = (hz: number) => `${frequencyPosition(hz, 100)}%`;
  const edges = createMemo(() => notchEdges(notch().centerHz, notch().q));

  let draggingEdge = false;
  const dragEdge = (event: PointerEvent) => {
    if (!draggingEdge) return;
    const rect = (
      event.currentTarget as HTMLElement
    ).parentElement!.getBoundingClientRect();
    const hz = frequencyAtPosition(event.clientX - rect.left, rect.width);
    const octaves = Math.max(
      0.05,
      2 * Math.abs(Math.log2(hz / notch().centerHz)),
    );
    setQ(qFromOctaves(octaves));
  };

  return (
    <div class="fw-stage phone:[--plot-height:12rem] desktop:[--plot-height:11rem] relative [--plot-height:clamp(18rem,48vh,32rem)]">
      <FrequencyVisualization {...props}>
        <div class="pointer-events-none absolute inset-0 col-start-1 col-end-2 row-start-2 row-end-3">
          <Show when={notch().enabled}>
            {(['fromHz', 'toHz'] as const).map(side => (
              <Button
                class="fw-edge pointer-events-auto absolute -ml-4 w-8 cursor-ew-resize touch-none p-0"
                aria-label={`Край выреза (${side === 'fromHz' ? 'нижний' : 'верхний'}), ширина ${octaveText(notch().q)}`}
                style={{
                  left: x(edges()[side]),
                  top: `${PLOT_TOP}px`,
                  bottom: `${PLOT_BOTTOM}px`,
                }}
                onPointerDown={event => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  draggingEdge = true;
                  haptic(8);
                }}
                onPointerMove={dragEdge}
                onPointerUp={() => {
                  draggingEdge = false;
                  haptic(5);
                }}
                onPointerCancel={() => (draggingEdge = false)}
                onLostPointerCapture={() => (draggingEdge = false)}
                onKeyDown={event => {
                  const step = arrowStep(event.key);
                  if (!step) return;
                  const factor = step === 1 ? 1.1 : 1 / 1.1;
                  event.preventDefault();
                  const wider = side === 'toHz' ? factor : 1 / factor;
                  const next = Math.round((notch().q / wider) * 100) / 100;
                  setQ(Math.min(5, Math.max(0.1, next)));
                }}
              >
                <span class="fw-edge__grip absolute top-1/2 left-1/2 h-12 w-2.5 rounded-[999px]" />
              </Button>
            ))}
            <span
              class="fw-notch-label absolute bottom-[34px] rounded-[999px] px-2 py-0.5 text-(length:--text-xs) whitespace-nowrap"
              style={{ left: x(notch().centerHz) }}
            >
              вырез {octaveText(notch().q)}
            </span>
          </Show>
          <Show when={showDots()}>
            <div
              class="fw-dots phone:bottom-[34px] absolute inset-x-0 bottom-[38px] h-6 rounded-[999px]"
              role="group"
              aria-label="Слышимость частот: нажмите точку, чтобы проверить"
            >
              <HearingFrequencies {...props} position={x} />
            </div>
          </Show>
        </div>
      </FrequencyVisualization>
    </div>
  );
}
