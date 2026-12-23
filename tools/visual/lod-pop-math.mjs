// R8.4 LOD-pop metric over a QA tile trace (src/game/qa.ts traceTiles):
// frames[t][row * columns + column] is the mean luma (0–255) of a 64 px tile.
//
// A pop is a one-frame step that its neighbours do not share: smooth camera
// motion changes a tile's luma by similar amounts on consecutive frames, while
// a LOD swap jumps once. For tile k at frame t,
//   excess = |d(t)| − max(|d(t−1)|, |d(t+1)|),  d(t) = L(t) − L(t−1),
// and the event counts when excess / max(L(t−1), floor) exceeds `threshold`.

/** Tiles inside a fractional screen region (defaults: the distant LOD band). */
export function regionTiles(columns, rows, region = {}) {
  const { left = 0.15, right = 0.85, top = 0.1, bottom = 0.6 } = region;
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) / rows;
    if (y < top || y > bottom) continue;
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) / columns;
      if (x >= left && x <= right) tiles.push(row * columns + column);
    }
  }
  return tiles;
}

export function popEvents(trace, { threshold = 0.08, floor = 16, region } = {}) {
  const { frames, columns, rows } = trace;
  const tiles = region === "all" ? [...frames[0].keys()] : regionTiles(columns, rows, region);
  const events = [];
  for (const k of tiles) {
    for (let t = 2; t < frames.length - 1; t++) {
      const before = frames[t - 1][k] - frames[t - 2][k];
      const step = frames[t][k] - frames[t - 1][k];
      const after = frames[t + 1][k] - frames[t][k];
      const excess = Math.abs(step) - Math.max(Math.abs(before), Math.abs(after));
      const relative = excess / Math.max(frames[t - 1][k], floor);
      if (relative > threshold)
        events.push({
          frame: t,
          tile: k,
          column: k % columns,
          row: Math.floor(k / columns),
          relative: +relative.toFixed(3),
        });
    }
  }
  return events.sort((a, b) => b.relative - a.relative);
}

/**
 * Pops attributable to a level-of-detail switch: the same one-frame excess,
 * judged only in tiles that the switched object's screen rectangle touches,
 * on the switch frame and the one after it. `trace.lod` rows are
 * [frame, kind, x0, y0, x1, y1] in buffer pixels with a top-left origin.
 */
export function gatedPopEvents(trace, { threshold = 0.08, floor = 16 } = {}) {
  const { frames, columns, rows, tile } = trace;
  const seen = new Set();
  const events = [];
  for (const [frame, kind, x0, y0, x1, y1] of trace.lod ?? []) {
    const c0 = Math.max(0, Math.floor(x0 / tile));
    const c1 = Math.min(columns - 1, Math.floor((x1 - 1) / tile));
    const r0 = Math.max(0, Math.floor(y0 / tile));
    const r1 = Math.min(rows - 1, Math.floor((y1 - 1) / tile));
    for (let t = Math.max(2, frame); t <= Math.min(frames.length - 2, frame + 1); t++) {
      for (let row = r0; row <= r1; row++) {
        for (let column = c0; column <= c1; column++) {
          const k = row * columns + column;
          const key = t * columns * rows + k;
          if (seen.has(key)) continue;
          seen.add(key);
          const before = frames[t - 1][k] - frames[t - 2][k];
          const step = frames[t][k] - frames[t - 1][k];
          const after = frames[t + 1][k] - frames[t][k];
          const excess = Math.abs(step) - Math.max(Math.abs(before), Math.abs(after));
          const relative = excess / Math.max(frames[t - 1][k], floor);
          if (relative > threshold)
            events.push({ frame: t, kind, tile: k, column, row, relative: +relative.toFixed(3) });
        }
      }
    }
  }
  return events.sort((a, b) => b.relative - a.relative);
}

/** Switch counts by kind, for the report. */
export function lodSwitchCounts(trace) {
  const counts = {};
  for (const [, kind] of trace.lod ?? []) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}
