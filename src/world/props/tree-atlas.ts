import { makeDataTexture } from "../../rendering/texture-factory";

/**
 * Procedural foliage atlas for the original Lisbon trees.
 *
 * Eight 256 px tiles in a 4×2 grid. Every tile is painted in code from leaf,
 * needle and petal primitives with anti-aliased alpha edges, so alpha-tested
 * cards keep a clean silhouette through the mip chain. The tiles hold
 * luminance only. Species colour comes from vertex and instance tints, so a
 * single atlas serves every tree and per-tree hue variation costs nothing.
 */
export const ATLAS_TILE = 256;
export const ATLAS_COLUMNS = 4;
export const ATLAS_ROWS = 2;
export const ATLAS_WIDTH = ATLAS_TILE * ATLAS_COLUMNS;
export const ATLAS_HEIGHT = ATLAS_TILE * ATLAS_ROWS;
/** Inset that keeps bilinear and low mips from sampling the neighbouring tile. */
export const ATLAS_PAD = 6;

export const enum AtlasSlot {
  Bark = 0,
  Broadleaf = 1,
  Needles = 2,
  Lanceolate = 3,
  Blossom = 4,
  Pinnate = 5,
}

export function slotOrigin(slot: number): readonly [u0: number, v0: number] {
  return [(slot % ATLAS_COLUMNS) * ATLAS_TILE, Math.floor(slot / ATLAS_COLUMNS) * ATLAS_TILE];
}

/** Atlas UV for a tile-local coordinate in [0, 1]². */
export function atlasUv(slot: number, u: number, v: number): readonly [number, number] {
  const [x0, y0] = slotOrigin(slot);
  const span = ATLAS_TILE - ATLAS_PAD * 2;
  return [(x0 + ATLAS_PAD + u * span) / ATLAS_WIDTH, (y0 + ATLAS_PAD + v * span) / ATLAS_HEIGHT];
}

function hash(x: number, y: number, seed: number, salt = 0) {
  let bits =
    Math.imul(x | 0, 0x8da6b343) ^
    Math.imul(y | 0, 0xd8163841) ^
    Math.imul(seed | 0, 0xcb1ab31f) ^
    Math.imul(salt | 0, 0x9e3779b1);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1]. */
function vnoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed),
    b = hash(ix + 1, iy, seed),
    c = hash(ix, iy + 1, seed),
    d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

type Shape = "ovate" | "lance" | "needle" | "petal" | "leaflet";

/** Half-width of a leaf at fraction t from base (0) to tip (1), in units of its width. */
export function leafProfile(shape: Shape, t: number) {
  if (t <= 0 || t >= 1) return 0;
  switch (shape) {
    case "ovate": // broadest below the middle, drawn to a point
      return Math.sin(Math.PI * t ** 0.78) ** 0.85 * (1 - 0.2 * t);
    case "lance": // long, narrow, sickle eucalyptus leaf
      return Math.sin(Math.PI * t ** 0.9) ** 0.7;
    case "needle":
      return t < 0.92 ? 1 : (1 - t) / 0.08;
    case "leaflet":
      return Math.sin(Math.PI * t) ** 0.6;
    case "petal": // bell flower seen side-on: narrow tube opening to a round mouth
      return Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * (0.55 + 0.45 * t);
  }
}

class Painter {
  readonly pixels = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
  private x0 = 0;
  private y0 = 0;
  private fade = false;
  /** Foliage tiles fade to transparent at their borders so no card shows a cut edge. */
  tile(slot: number) {
    [this.x0, this.y0] = slotOrigin(slot);
    this.fade = slot !== AtlasSlot.Bark;
  }
  constructor() {
    // Transparent texels carry a mid foliage tone, not black, so bilinear
    // filtering and mips never draw dark halos around alpha-tested leaves.
    for (let i = 0; i < this.pixels.length; i += 4) this.pixels.fill(140, i, i + 3);
  }
  /** Straight-alpha "over" composite of a tone at the given coverage. */
  private put(x: number, y: number, tone: number, coverage: number) {
    if (coverage <= 0 || x < 0 || y < 0 || x >= ATLAS_TILE || y >= ATLAS_TILE) return;
    if (this.fade) {
      const edge = Math.min(x, y, ATLAS_TILE - 1 - x, ATLAS_TILE - 1 - y) - ATLAS_PAD;
      coverage *= Math.max(0, Math.min(1, edge / 12));
      if (coverage <= 0) return;
    }
    const index = ((this.y0 + y) * ATLAS_WIDTH + this.x0 + x) * 4;
    const a = Math.min(1, coverage);
    const below = this.pixels[index + 3]! / 255;
    const alpha = a + below * (1 - a);
    // A write that leaves the texel transparent must not change its fill tone.
    if (Math.round(alpha * 255) === 0) return;
    const old = this.pixels[index]! / 255;
    const value = (tone * a + old * below * (1 - a)) / alpha;
    const out = Math.max(0, Math.min(255, Math.round(value * 255)));
    this.pixels[index] = out;
    this.pixels[index + 1] = out;
    this.pixels[index + 2] = out;
    this.pixels[index + 3] = Math.round((a + below * (1 - a)) * 255);
  }
  fill(tone: (x: number, y: number) => number) {
    for (let y = 0; y < ATLAS_TILE; y++)
      for (let x = 0; x < ATLAS_TILE; x++) this.put(x, y, tone(x, y), 1);
  }
  /** A stem from a to b with linearly tapering width. */
  stem(ax: number, ay: number, bx: number, by: number, w0: number, w1: number, tone: number) {
    const dx = bx - ax,
      dy = by - ay;
    const length = Math.hypot(dx, dy);
    if (length < 0.5) return;
    const pad = Math.max(w0, w1) + 1;
    for (let y = Math.floor(Math.min(ay, by) - pad); y <= Math.max(ay, by) + pad; y++)
      for (let x = Math.floor(Math.min(ax, bx) - pad); x <= Math.max(ax, bx) + pad; x++) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (length * length)));
        const distance = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        const half = (w0 + (w1 - w0) * t) / 2;
        this.put(x, y, tone, half + 0.5 - distance);
      }
  }
  /**
   * A leaf from its base along `angle`. Shading: a darker midrib, one blade
   * half lit, the base slightly shaded, and an optional sickle bend.
   */
  leaf(
    shape: Shape,
    bx: number,
    by: number,
    angle: number,
    length: number,
    width: number,
    tone: number,
    bend = 0,
  ) {
    const ux = Math.cos(angle),
      uy = Math.sin(angle);
    const reach = length + width;
    for (let y = Math.floor(by - reach); y <= by + reach; y++)
      for (let x = Math.floor(bx - reach); x <= bx + reach; x++) {
        const px = x - bx,
          py = y - by;
        const along = px * ux + py * uy;
        const t = along / length;
        if (t <= 0 || t >= 1) continue;
        // Bend the midline sideways in proportion to t²: sickle leaves.
        const across = -px * uy + py * ux - bend * length * t * t;
        const half = (leafProfile(shape, t) * width) / 2;
        const coverage = half + 0.5 - Math.abs(across);
        if (coverage <= 0) continue;
        const side = across > 0 ? 1 : 0.8;
        const rib = Math.abs(across) < Math.max(0.6, width * 0.06) ? 0.78 : 1;
        const base = 0.82 + 0.18 * Math.min(1, t * 2.4);
        this.put(x, y, tone * side * rib * base, coverage);
      }
  }
}

function paintBark(p: Painter) {
  p.tile(AtlasSlot.Bark);
  const T = ATLAS_TILE;
  p.fill((x, y) => {
    // Interlaced ridges: fissure lines follow a noise-warped vertical flow,
    // so ridges merge and split like real corticated bark instead of a grid.
    // The warp wraps horizontally (period T) so trunk seams do not show.
    const u = (x / T) * Math.PI * 2;
    const warp =
      vnoise(Math.cos(u) * 2 + 7, y * 0.018, 3) * 3.2 + vnoise(Math.sin(u) * 2 + 3, y * 0.05, 4);
    const ridge = Math.sin(u * 9 + warp * 2.4);
    const fissure = Math.max(0, -ridge) ** 3;
    const plate = Math.max(0, Math.sin(y * 0.11 + warp * 1.7)) ** 14;
    const grain = vnoise(x * 0.5, y * 0.12, 5) * 0.12 + hash(x, y, 6) * 0.06;
    const patch = vnoise(x * 0.04, y * 0.03, 7) * 0.12;
    return 0.6 + grain + patch - fissure * 0.42 - plate * 0.1;
  });
}

/** A plane/linden spray: a forked twig carrying alternate ovate leaves. */
function paintBroadleaf(p: Painter) {
  p.tile(AtlasSlot.Broadleaf);
  const T = ATLAS_TILE;
  for (let branch = 0; branch < 5; branch++) {
    const ax = T * (0.22 + branch * 0.14 + (hash(branch, 0, 11) - 0.5) * 0.06);
    const ay = T * 0.9;
    const angle = -Math.PI / 2 + (branch - 2) * 0.3 + (hash(branch, 1, 11) - 0.5) * 0.25;
    const length = T * (0.5 + hash(branch, 2, 11) * 0.22);
    const tx = ax + Math.cos(angle) * length,
      ty = ay + Math.sin(angle) * length;
    p.stem(ax, ay, tx, ty, 3.2, 1.2, 0.3);
    const leaves = 10;
    for (let i = 0; i < leaves; i++) {
      const t = 0.2 + (0.8 * i) / leaves;
      const sx = ax + (tx - ax) * t,
        sy = ay + (ty - ay) * t;
      const side = i % 2 ? 1 : -1;
      const spread = 0.55 + hash(branch, i, 12) * 0.5;
      // Some leaves face the viewer and foreshorten: shorter and rounder.
      const facing = hash(branch, i, 13) < 0.3 ? 0.62 : 1;
      const leafLength = T * (0.13 + hash(branch, i, 14) * 0.07) * facing;
      const tone = 0.58 + hash(branch, i, 15) * 0.38;
      const petiole = leafLength * 0.16;
      const la = angle + side * spread;
      p.stem(sx, sy, sx + Math.cos(la) * petiole, sy + Math.sin(la) * petiole, 1.4, 1, 0.34);
      p.leaf(
        "ovate",
        sx + Math.cos(la) * petiole,
        sy + Math.sin(la) * petiole,
        la,
        leafLength,
        leafLength * (0.62 + 0.25 * (1 - facing)),
        tone,
        (hash(branch, i, 16) - 0.5) * 0.25,
      );
    }
    // Terminal leaf.
    p.leaf("ovate", tx, ty, angle, T * 0.15, T * 0.1, 0.8);
  }
}

/** Stone-pine needle rosettes along a short shoot. */
function paintNeedles(p: Painter) {
  p.tile(AtlasSlot.Needles);
  const T = ATLAS_TILE;
  const rosettes = 9;
  const centres: [number, number][] = [];
  // A jittered 3×3 lattice spreads the rosettes over the whole card.
  for (let r = 0; r < rosettes; r++)
    centres.push([
      T * (0.22 + (r % 3) * 0.28 + (hash(r, 0, 21) - 0.5) * 0.12),
      T * (0.22 + Math.floor(r / 3) * 0.28 + (hash(r, 1, 21) - 0.5) * 0.12),
    ]);
  for (let r = 1; r < rosettes; r++)
    p.stem(centres[r - 1]![0], centres[r - 1]![1], centres[r]![0], centres[r]![1], 2.6, 2, 0.32);
  centres.forEach(([cx, cy], r) => {
    const needles = 70;
    for (let n = 0; n < needles; n++) {
      const angle = (n / needles) * Math.PI * 2 + hash(r, n, 22) * 0.4;
      const length = T * (0.09 + hash(r, n, 23) * 0.08);
      const tone = 0.5 + hash(r, n, 24) * 0.45;
      p.leaf("needle", cx, cy, angle, length, 1.7, tone, (hash(r, n, 25) - 0.5) * 0.12);
    }
  });
}

/** Eucalyptus: drooping shoots with long sickle-shaped leaves. */
function paintLanceolate(p: Painter) {
  p.tile(AtlasSlot.Lanceolate);
  const T = ATLAS_TILE;
  for (let shoot = 0; shoot < 4; shoot++) {
    const ax = T * (0.18 + shoot * 0.21 + hash(shoot, 0, 31) * 0.08);
    const ay = T * 0.04;
    const tx = ax + (hash(shoot, 1, 31) - 0.5) * T * 0.2;
    const ty = T * (0.7 + hash(shoot, 2, 31) * 0.24);
    p.stem(ax, ay, tx, ty, 2.4, 1, 0.36);
    for (let i = 0; i < 7; i++) {
      const t = 0.12 + i * 0.13;
      const sx = ax + (tx - ax) * t,
        sy = ay + (ty - ay) * t;
      const side = i % 2 ? 1 : -1;
      // Hanging leaves: pointing down, splayed a little to either side.
      const angle = Math.PI / 2 + side * (0.25 + hash(shoot, i, 32) * 0.45);
      const length = T * (0.2 + hash(shoot, i, 33) * 0.08);
      p.leaf(
        "lance",
        sx,
        sy,
        angle,
        length,
        length * 0.2,
        0.6 + hash(shoot, i, 34) * 0.36,
        side * 0.18,
      );
    }
  }
}

/** Jacaranda panicles: clustered trumpet flowers on fine stalks. */
function paintBlossom(p: Painter) {
  p.tile(AtlasSlot.Blossom);
  const T = ATLAS_TILE;
  for (let cluster = 0; cluster < 9; cluster++) {
    // Jittered 3×3 lattice so the panicles cover the whole card.
    const cx = T * (0.22 + (cluster % 3) * 0.28 + (hash(cluster, 0, 41) - 0.5) * 0.1);
    const cy = T * (0.24 + Math.floor(cluster / 3) * 0.27 + (hash(cluster, 1, 41) - 0.5) * 0.08);
    p.stem(cx, cy + T * 0.11, cx, cy - T * 0.08, 1.8, 0.8, 0.42);
    for (let f = 0; f < 26; f++) {
      // Conical panicle: wide and dense low, thinning toward the tip.
      const h = Math.sqrt(hash(cluster, f, 42));
      const fy = cy + T * 0.1 - (1 - h) * T * 0.2;
      const fx = cx + (hash(cluster, f, 43) - 0.5) * T * 0.15 * h;
      const angle = -Math.PI / 2 + (hash(cluster, f, 44) - 0.5) * 2.8;
      const length = T * (0.04 + hash(cluster, f, 45) * 0.02);
      p.leaf("petal", fx, fy, angle, length, length * 0.95, 0.66 + hash(cluster, f, 46) * 0.34);
    }
  }
}

/** Jacaranda foliage: bipinnate fern-like fronds of tiny leaflets. */
function paintPinnate(p: Painter) {
  p.tile(AtlasSlot.Pinnate);
  const T = ATLAS_TILE;
  for (let frond = 0; frond < 5; frond++) {
    const ax = T * (0.24 + frond * 0.13 + (hash(frond, 0, 51) - 0.5) * 0.06);
    const ay = T * 0.9;
    const angle = -Math.PI / 2 + (frond - 2) * 0.22 + (hash(frond, 1, 51) - 0.5) * 0.2;
    const length = T * (0.55 + hash(frond, 2, 51) * 0.2);
    const tx = ax + Math.cos(angle) * length,
      ty = ay + Math.sin(angle) * length;
    p.stem(ax, ay, tx, ty, 2.2, 0.8, 0.34);
    for (let pinna = 0; pinna < 10; pinna++) {
      const t = 0.15 + pinna * 0.085;
      const sx = ax + (tx - ax) * t,
        sy = ay + (ty - ay) * t;
      for (const side of [-1, 1]) {
        const pa = angle + side * (0.95 + hash(frond, pinna, 52) * 0.25);
        const plen = T * 0.1 * (1 - t * 0.5);
        const px = sx + Math.cos(pa) * plen,
          py = sy + Math.sin(pa) * plen;
        p.stem(sx, sy, px, py, 1, 0.6, 0.38);
        for (let leaflet = 1; leaflet <= 6; leaflet++) {
          const lt = leaflet / 6.5;
          const lx = sx + (px - sx) * lt,
            ly = sy + (py - sy) * lt;
          for (const flip of [-1, 1])
            p.leaf(
              "leaflet",
              lx,
              ly,
              pa + flip * 1.1,
              T * 0.026,
              T * 0.014,
              0.6 + hash(frond * 7 + pinna, leaflet, 53 + flip) * 0.38,
            );
        }
      }
    }
  }
}

/** Raw RGBA pixels of the atlas (exported for tests and coverage checks). */
export function paintTreeAtlas() {
  const painter = new Painter();
  paintBark(painter);
  paintBroadleaf(painter);
  paintNeedles(painter);
  paintLanceolate(painter);
  paintBlossom(painter);
  paintPinnate(painter);
  return painter.pixels;
}

/** Fraction of a tile's pixels that are opaque enough to survive alpha testing. */
export function tileCoverage(pixels: Uint8Array, slot: number, threshold = 128) {
  const [x0, y0] = slotOrigin(slot);
  let covered = 0;
  for (let y = 0; y < ATLAS_TILE; y++)
    for (let x = 0; x < ATLAS_TILE; x++)
      if (pixels[((y0 + y) * ATLAS_WIDTH + x0 + x) * 4 + 3]! >= threshold) covered++;
  return covered / (ATLAS_TILE * ATLAS_TILE);
}

export function createTreeTexture() {
  return makeDataTexture(
    { name: "lisbon-tree-bark-and-foliage", role: "color" },
    paintTreeAtlas(),
    ATLAS_WIDTH,
    ATLAS_HEIGHT,
  );
}
