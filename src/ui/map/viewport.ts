import type { BoundsXZ, Vec2 } from "../../contracts";

export function fitScale(bounds: BoundsXZ, width: number, height: number) {
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
  return Math.min(width / (spanX * 1.18), height / (spanZ * 1.18));
}

export function clampCenter(bounds: BoundsXZ, center: Vec2): Vec2 {
  const padX = (bounds.maxX - bounds.minX) * 0.35 + 40;
  const padZ = (bounds.maxZ - bounds.minZ) * 0.35 + 40;
  return {
    x: Math.min(bounds.maxX + padX, Math.max(bounds.minX - padX, center.x)),
    z: Math.min(bounds.maxZ + padZ, Math.max(bounds.minZ - padZ, center.z)),
  };
}

export function worldPoint(
  center: Vec2,
  scale: number,
  x: number,
  y: number,
  width: number,
  height: number,
): Vec2 {
  return { x: center.x + (x - width / 2) / scale, z: center.z + (y - height / 2) / scale };
}

export function niceScaleDistance(scale: number) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  let best = 1;
  for (const step of steps) {
    if (step * scale > 128) break;
    best = step;
  }
  return best;
}

/** Analytic exponential friction in screen pixels, independent of RAF rate. */
export function coast(velocity: Vec2, seconds: number) {
  const decay = Math.exp(-8 * seconds);
  const travel = (1 - decay) / 8;
  return {
    offset: { x: velocity.x * travel, z: velocity.z * travel },
    velocity: { x: velocity.x * decay, z: velocity.z * decay },
  };
}

/** Preserve zoom relative to the whole-city fit across viewport changes. */
export function createMapScale(bounds: BoundsXZ) {
  let fit = 0;
  return {
    value: 1,
    get ready() {
      return fit > 0;
    },
    resize(width: number, height: number, reset = false) {
      const next = fitScale(bounds, Math.max(40, width), Math.max(40, height));
      if (reset || !fit) this.value = next;
      else if (next !== fit) this.value *= next / fit;
      fit = next;
    },
  };
}
