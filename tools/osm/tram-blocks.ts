import type { LinePath } from "../../src/transit/lisbon/line-service";
type Sample = ReturnType<LinePath["at"]> & { s: number };

/** Derive intervals in metres from the loop seam, off the render thread. */
export function tramBlocks(path: LinePath, halfLength: number, halfWidth: number) {
  // Sample oriented car bodies on every pass through the alignment. Nearby
  // parallel tracks may be close enough to share a road but still fit both cars.
  const step = 0.5;
  const reach = halfLength + step / 2,
    width = halfWidth + 0.05;
  const cells = new Map<number, Sample[]>(),
    pairs: [number, number][] = [],
    visits: { start: number; end: number }[] = [];
  function overlaps(a: Sample, b: Sample) {
    const x = b.x - a.x,
      z = b.z - a.z;
    const dot = Math.abs(a.tx * b.tx + a.tz * b.tz),
      cross = Math.abs(a.tx * b.tz - a.tz * b.tx);
    const along = reach * (1 + dot) + width * cross,
      across = width * (1 + dot) + reach * cross;
    return (
      Math.abs(x * a.tx + z * a.tz) < along &&
      Math.abs(x * a.tz - z * a.tx) < across &&
      Math.abs(x * b.tx + z * b.tz) < along &&
      Math.abs(x * b.tz - z * b.tx) < across
    );
  }
  for (let s = 0; s < path.length; s += step) {
    const p = { ...path.at(s), s },
      x = Math.floor(p.x / 10),
      z = Math.floor(p.z / 10);
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = z - 1; j <= z + 1; j++) {
        const group = cells.get(i * 1e5 + j);
        if (group)
          for (const q of group) {
            const d = s - q.s;
            if (Math.min(d, path.length - d) > 12 && overlaps(p, q)) pairs.push([q.s, s]);
          }
      }
    const key = x * 1e5 + z;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(p);
  }
  // Leave a metre to cover tangent changes and merge gaps shorter than
  // the following headway plus room to brake.
  for (const s of [...new Set(pairs.flat())].sort((a, b) => a - b)) {
    const prev = visits.at(-1);
    if (prev && prev.end + 32 >= s - 1) prev.end = s + 1;
    else visits.push({ start: s - 1, end: s + 1 });
  }

  // On routes with three or more passes through a street, each pair has its
  // own limits. A tram passing one junction must not lock a whole district.

  const passes = new Map<string, [number, number][]>();
  for (const pair of pairs) {
    const key = pair.map((s) => visits.findIndex((v) => s <= v.end)).join(",");
    if (!passes.has(key)) passes.set(key, []);
    passes.get(key)!.push(pair);
  }
  const blocks = [];
  for (const shared of passes.values()) {
    let min = Infinity,
      max = -Infinity,
      first = Infinity,
      last = -Infinity;
    for (const [a, b] of shared) {
      first = Math.min(first, a);
      last = Math.max(last, a);
      min = Math.min(min, b - a);
      max = Math.max(max, b - a);
    }
    // When two runs use the same rails in the same direction, their chainage
    // difference stays constant (within one car length either side). Use short
    // following sections there. Hold the full length on opposing runs so the
    // trams always meet at a passing place, never nose to nose on a single rail.
    const following = last - first > 96 && max - min < 2 * (2 * reach + 1);
    const sections = new Map<
      number,
      { start: number; end: number; otherStart: number; otherEnd: number }
    >();
    for (const [a, b] of shared) {
      const key = following ? Math.floor(a / 64) : 0;
      const span = sections.get(key);
      if (!span)
        sections.set(key, { start: a - 1, end: a + 1, otherStart: b - 1, otherEnd: b + 1 });
      else {
        span.start = Math.min(span.start, a - 1);
        span.end = Math.max(span.end, a + 1);
        span.otherStart = Math.min(span.otherStart, b - 1);
        span.otherEnd = Math.max(span.otherEnd, b + 1);
      }
    }
    for (const span of sections.values()) {
      // Across a reversing loop there may be no room to queue between visits.
      // Admit a single vehicle through the entire turn in that case.
      if (span.otherStart <= span.end + 16) {
        span.end = span.otherEnd;
        span.otherStart = span.start;
      }
      blocks.push(span);
    }
  }
  return blocks;
}
