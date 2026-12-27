/** Relative frame-to-frame luminance change of a presented sequence.
 * `maxStep` is the largest |L[i] / L[i-1] - 1|; p99Step the 99th percentile. */
export function frameSteps(luminance) {
  const steps = [];
  for (let i = 1; i < luminance.length; i++) {
    const previous = luminance[i - 1];
    if (!(previous > 0)) continue;
    steps.push(Math.abs(luminance[i] / previous - 1));
  }
  if (!steps.length) return { maxStep: 0, p99Step: 0, meanStep: 0, worstFrame: -1 };
  const sorted = [...steps].sort((a, b) => a - b);
  const maxStep = sorted.at(-1);
  return {
    maxStep: Number(maxStep.toFixed(5)),
    p99Step: Number(
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))].toFixed(5),
    ),
    meanStep: Number((steps.reduce((a, b) => a + b, 0) / steps.length).toFixed(5)),
    worstFrame: steps.indexOf(maxStep) + 1,
  };
}
