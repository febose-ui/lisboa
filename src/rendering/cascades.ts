/** Pure cascade split and texel snapping mathematics for sun shadows. */
export interface CascadeSplitOptions {
  readonly cascades: number;
  readonly nearM: number;
  readonly farM: number;
  /** 0 is uniform, 1 is logarithmic; practical splitting interpolates both. */
  readonly lambda?: number;
}

export function cascadeSplits(options: CascadeSplitOptions): readonly number[] {
  const count = Math.max(1, Math.floor(options.cascades));
  const near = Math.max(0.01, options.nearM);
  const far = Math.max(near + 1, options.farM);
  const lambda = Math.max(0, Math.min(1, options.lambda ?? 0.85));
  const splits = [near];
  for (let index = 1; index <= count; index++) {
    const fraction = index / count;
    const uniform = near + (far - near) * fraction;
    const logarithmic = near * (far / near) ** fraction;
    splits.push(lambda * logarithmic + (1 - lambda) * uniform);
  }
  return Object.freeze(splits);
}

/** Snap a light-space position to shadow-map texels so edges do not crawl. */
export function snapToShadowTexel(value: number, texelSize: number) {
  if (!Number.isFinite(value) || !Number.isFinite(texelSize) || texelSize <= 0) return value;
  return Math.round(value / texelSize) * texelSize;
}

export function shadowTexelSize(frustumWidthM: number, mapSizePx: number) {
  return Math.max(1e-6, frustumWidthM / Math.max(1, mapSizePx));
}

/** Alternating cadence: near cascades update often, distant cascades amortise. */
export function cascadeUpdateDue(frame: number, cascade: number, movedTexels: number) {
  if (movedTexels >= 0.5) return true;
  const interval = cascade === 0 ? 2 : Math.min(8, 2 ** (cascade + 1));
  const phase = cascade === 0 ? 0 : cascade === 1 ? 1 : cascade === 2 ? 3 : 7;
  return (frame - phase + interval) % interval === 0;
}

export function cascadeFadeStart(splitNear: number, splitFar: number) {
  const width = splitFar - splitNear;
  return splitFar - Math.max(1.5, width * 0.12);
}
