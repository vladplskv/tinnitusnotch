type RenderSegment = (
  target: Float32Array,
  offset: number,
  end: number,
  frame: number,
) => void;

// Keep the segment clock across arbitrary AudioWorklet block boundaries.
export function segmentRenderer(
  length: number,
  begin: () => RenderSegment | null,
) {
  let frame = length;
  let render: RenderSegment | null = null;
  return {
    process(target: Float32Array) {
      let offset = 0;
      while (offset < target.length) {
        if (frame === length) {
          render = begin();
          frame = 0;
        }
        const count = Math.min(length - frame, target.length - offset);
        const end = offset + count;
        if (render) render(target, offset, end, frame);
        else target.fill(0, offset, end);
        frame += count;
        offset = end;
      }
    },
  };
}
