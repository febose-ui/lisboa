/**
 * Road surface and tyre grip. Lisbon's older streets are paved in stone setts
 * (OSM surface=sett and friends), which grip less than asphalt and much less
 * once wet. The grid comes from `tools/osm/build-lisbon-surfaces.mjs`.
 */
export type RoadSurface = "asphalt" | "stone";

export interface SurfaceGridData {
  readonly cell: number;
  /** Row (z cell) → [x0, run, gap, run, gap, ...]. */
  readonly rows: Readonly<Record<string, readonly number[]>>;
}

/** Grip multiplier for a surface at a wetness from 0 (dry) to 1 (soaked). */
export function surfaceGrip(surface: RoadSurface, wetness: number): number {
  const wet = Math.min(1, Math.max(0, wetness));
  return surface === "stone" ? 0.8 - 0.25 * wet : 1 - 0.2 * wet;
}

export function createSurfaceGrid(data: SurfaceGridData) {
  const { cell } = data;
  // Expand each row to sorted [start, end) column pairs for binary search.
  const rows = new Map<number, Int32Array>();
  for (const [key, runs] of Object.entries(data.rows)) {
    const spans: number[] = [];
    let x = runs[0] ?? 0;
    for (let i = 1; i < runs.length; i += 2) {
      const run = runs[i]!;
      spans.push(x, x + run);
      x += run + (runs[i + 1] ?? 0);
    }
    rows.set(Number(key), Int32Array.from(spans));
  }
  return {
    at(x: number, z: number): RoadSurface {
      const spans = rows.get(Math.floor(z / cell));
      if (!spans) return "asphalt";
      const cx = Math.floor(x / cell);
      let lo = 0;
      let hi = spans.length / 2 - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cx < spans[mid * 2]!) hi = mid - 1;
        else if (cx >= spans[mid * 2 + 1]!) lo = mid + 1;
        else return "stone";
      }
      return "asphalt";
    },
  };
}
export type SurfaceGrid = ReturnType<typeof createSurfaceGrid>;

/**
 * Roads wet within about half a minute of steady rain and take a few minutes
 * to dry. Returns the next wetness for `precipitation` (0–1).
 */
export function stepWetness(wetness: number, precipitation: number, seconds: number) {
  const target = Math.min(1, Math.max(0, precipitation) * 1.6);
  const rate = target > wetness ? 1 / 25 : 1 / 240;
  const next = wetness + (target - wetness) * Math.min(1, seconds * rate * 3);
  return Math.min(1, Math.max(0, next));
}
