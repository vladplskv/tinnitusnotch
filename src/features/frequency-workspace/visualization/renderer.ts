import { frequencyPosition } from './frequency-scale';
import type { VisualizationDescription } from './overlays';

export interface FrequencyVisualizationFrame {
  readonly width: number;
  readonly height: number;
  readonly minDecibels: number;
  readonly maxDecibels: number;
  readonly spectrum: Float32Array | null;
  readonly description: VisualizationDescription;
  readonly previousDescription?: VisualizationDescription | null;
  readonly transitionProgress?: number;
}

export const PLOT_TOP = 10;
export const PLOT_BOTTOM = 26;

/* Palette shared with the workspace CSS tokens: tone is the person's
   frequency, sound is everything the therapy plays or removes. */
const COLORS = {
  well: '#141413',
  grid: 'rgba(238, 238, 234, 0.16)',
  axis: 'rgba(238, 238, 234, 0.55)',
  tone: '#ff7f11',
  sound: '#eeeeea',
  soundFill: 'rgba(238, 238, 234, 0.06)',
  soundHatch: 'rgba(238, 238, 234, 0.16)',
  spectrum: 'rgba(238, 238, 234, 0.85)',
} as const;
const CANVAS_FONT = 'Onest, system-ui, sans-serif';

export function drawFrequencyVisualization(
  context: CanvasRenderingContext2D,
  frame: FrequencyVisualizationFrame,
): void {
  const { width, height, minDecibels, maxDecibels, spectrum, description } =
    frame;
  const bottom = height - PLOT_BOTTOM;
  const plotHeight = height - PLOT_TOP - PLOT_BOTTOM;
  const x = (hz: number) => frequencyPosition(hz, width);
  const y = (db: number, min = minDecibels, max = maxDecibels) => {
    const ratio =
      (Math.min(max, Math.max(min, db)) - min) / Math.max(1, max - min);
    return PLOT_TOP + (1 - ratio) * Math.max(1, plotHeight);
  };
  function line(x1: number, y1: number, x2: number, y2: number) {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

  function drawGrid() {
    context.save();
    context.strokeStyle = COLORS.grid;
    context.fillStyle = COLORS.axis;
    context.font = `11px ${CANVAS_FONT}`;
    context.lineWidth = 1;
    context.setLineDash([1, 3]);
    for (const db of [-75, -50, -25]) {
      const row = Math.round(y(db)) + 0.5;
      line(0, row, width, row);
    }
    const ticks =
      width < 480
        ? [125, 500, 2_000, 8_000]
        : [63, 125, 250, 500, 1_000, 2_000, 4_000, 8_000, 16_000];
    context.textAlign = 'center';
    for (const hz of ticks) {
      const column = Math.round(x(hz)) + 0.5;
      line(column, PLOT_TOP, column, bottom);
      context.fillText(
        hz < 1_000 ? String(hz) : `${hz / 1_000}к`,
        column,
        height - 9,
      );
    }
    context.textAlign = 'right';
    context.fillText('Гц', width - 6, height - 9);
    context.restore();
  }

  function drawDescription(layer: VisualizationDescription, alpha: number) {
    context.save();
    context.globalAlpha = alpha;
    for (const band of layer.bands) {
      const from = x(band.fromHz);
      const to = x(band.toHz);
      const bandWidth = Math.max(1, to - from);
      context.fillStyle = COLORS.soundFill;
      context.fillRect(from, PLOT_TOP, bandWidth, plotHeight);
      context.strokeStyle = COLORS.sound;
      context.globalAlpha = alpha * 0.55;
      context.setLineDash(band.line === 'dashed' ? [5, 5] : []);
      for (const edge of [from, to]) {
        const column = Math.round(edge) + 0.5;
        line(column, PLOT_TOP, column, bottom);
      }
      context.globalAlpha = alpha;
      if (band.pattern === 'hatched') {
        context.save();
        context.beginPath();
        context.rect(from, PLOT_TOP, bandWidth, plotHeight);
        context.clip();
        context.strokeStyle = COLORS.soundHatch;
        context.setLineDash([]);
        for (let column = from - plotHeight; column < to; column += 9) {
          line(column, bottom, column + plotHeight, PLOT_TOP);
        }
        context.restore();
      }
    }
    for (const curve of layer.responseCurves) {
      context.strokeStyle = COLORS.sound;
      context.lineWidth = 1.5;
      context.setLineDash(curve.line === 'dashed' ? [5, 5] : []);
      context.beginPath();
      curve.points.forEach((point, index) => {
        const px = x(point.frequencyHz);
        const py = y(point.decibels, -100, 0);
        if (index === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      });
      context.stroke();
    }
    context.restore();
  }

  context.clearRect(0, 0, width, height);
  context.fillStyle = COLORS.well;
  context.fillRect(0, 0, width, height);
  drawGrid();
  const previous = frame.previousDescription;
  const progress = previous
    ? Math.min(1, Math.max(0, frame.transitionProgress ?? 1))
    : 1;
  if (previous) drawDescription(previous, 1 - progress);
  drawDescription(description, progress);

  if (spectrum !== null) {
    context.save();
    context.strokeStyle = COLORS.spectrum;
    context.lineWidth = 1.5;
    context.lineJoin = 'round';
    context.beginPath();
    let started = false;
    for (let column = 0; column < spectrum.length; column++) {
      const db = spectrum[column];
      if (db <= minDecibels) continue;
      if (started) context.lineTo(column, y(db));
      else context.moveTo(column, y(db));
      started = true;
    }
    if (started) context.stroke();
    context.restore();
  }
  context.save();
  context.strokeStyle = COLORS.tone;
  context.fillStyle = COLORS.tone;
  context.lineWidth = 2;
  for (const marker of description.markers) {
    const column = Math.round(x(marker.frequencyHz));
    line(column, PLOT_TOP, column, bottom);
    context.beginPath();
    context.arc(column, PLOT_TOP, 4, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}
