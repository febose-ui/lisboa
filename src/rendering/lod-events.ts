/**
 * QA sink for level-of-detail switches (R8.4). Systems that swap detail tiers,
 * cull whole tiles or rebuild a chunk at another resolution report the world
 * box they changed; the tile-luma trace projects these boxes to the screen so
 * the LOD-pop test judges only pixels a switch could have touched. Reporting
 * is a no-op unless a trace is running.
 */
export interface LodSwitch {
  readonly kind: string;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export const lodEvents = {
  enabled: false,
  pending: [] as LodSwitch[],
};

export function reportLodSwitch(
  kind: string,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
) {
  if (!lodEvents.enabled) return;
  if (![minX, minY, minZ, maxX, maxY, maxZ].every(Number.isFinite)) return;
  lodEvents.pending.push({ kind, min: [minX, minY, minZ], max: [maxX, maxY, maxZ] });
}

/**
 * Screen rectangle in drawing-buffer pixels (top-left origin) covering a
 * world box, given a column-major view-projection matrix. Returns undefined
 * when the box is entirely behind the camera or off screen; a box that
 * straddles the camera plane covers the whole screen.
 */
export function projectBox(
  viewProjection: ArrayLike<number>,
  box: LodSwitch,
  width: number,
  height: number,
): [number, number, number, number] | undefined {
  const m = viewProjection;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  let behind = 0;
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? box.max[0] : box.min[0];
    const y = i & 2 ? box.max[1] : box.min[1];
    const z = i & 4 ? box.max[2] : box.min[2];
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    if (w <= 1e-4) {
      behind++;
      continue;
    }
    const nx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
    const ny = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
    x0 = Math.min(x0, nx);
    x1 = Math.max(x1, nx);
    y0 = Math.min(y0, ny);
    y1 = Math.max(y1, ny);
  }
  if (behind === 8) return undefined;
  if (behind > 0) return [0, 0, width, height];
  if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return undefined;
  const px = (v: number) => Math.round(((Math.max(-1, Math.min(1, v)) + 1) / 2) * width);
  const py = (v: number) => Math.round(((1 - Math.max(-1, Math.min(1, v))) / 2) * height);
  return [px(x0), py(y1), px(x1), py(y0)];
}
