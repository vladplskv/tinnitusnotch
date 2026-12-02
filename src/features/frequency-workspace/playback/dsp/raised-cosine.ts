export function raisedCosineEnvelope(
  edgeDistance: number,
  rampSamples: number,
): number {
  return edgeDistance < rampSamples
    ? 0.5 * (1 - Math.cos((Math.PI * edgeDistance) / rampSamples))
    : 1;
}
