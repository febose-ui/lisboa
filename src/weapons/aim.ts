import type { Vec3 } from "../contracts";

export interface Body {
  readonly id: string;
  readonly position: Vec3;
}

const BODY_RADIUS = 0.3;
const BODY_HEIGHT = 1.78;

/** The first standing person a unit ray meets within `range`, as an upright cylinder. */
export function firstBody<T extends Body>(
  origin: Vec3,
  direction: Vec3,
  range: number,
  bodies: Iterable<T>,
): { readonly body: T; readonly distance: number } | undefined {
  const flat = Math.hypot(direction.x, direction.z);
  if (flat < 1e-4) return undefined;
  const dx = direction.x / flat;
  const dz = direction.z / flat;
  let best: { body: T; distance: number } | undefined;
  for (const body of bodies) {
    const x = body.position.x - origin.x;
    const z = body.position.z - origin.z;
    const along = x * dx + z * dz;
    const aside = Math.abs(x * dz - z * dx);
    if (along <= 0 || aside > BODY_RADIUS) continue;
    const distance = (along - Math.sqrt(BODY_RADIUS ** 2 - aside ** 2)) / flat;
    if (distance < 0 || distance > (best?.distance ?? range)) continue;
    const y = origin.y + direction.y * distance - body.position.y;
    if (y >= 0 && y <= BODY_HEIGHT) best = { body, distance };
  }
  return best;
}

/** Offsets a unit view direction by yaw and pitch within a square cone. */
export function spreadDirection(view: Vec3, spread: number, random: () => number): Vec3 {
  const flat = Math.hypot(view.x, view.z) || 1e-6;
  const right = { x: -view.z / flat, z: view.x / flat };
  const yaw = (random() * 2 - 1) * Math.tan(spread);
  const pitch = (random() * 2 - 1) * Math.tan(spread);
  const up = { x: -right.z * view.y, y: flat, z: right.x * view.y };
  const x = view.x + right.x * yaw + up.x * pitch;
  const y = view.y + up.y * pitch;
  const z = view.z + right.z * yaw + up.z * pitch;
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
}

/**
 * Splits a walk direction for a body that keeps facing its target: the hips
 * turn up to a quarter turn towards the movement, and beyond that the legs
 * step backwards.
 */
export function strafe(facing: number, velocityX: number, velocityZ: number) {
  if (Math.hypot(velocityX, velocityZ) < 0.25) return { twist: 0, backward: false };
  let twist = Math.atan2(-velocityX, -velocityZ) - facing;
  twist = Math.atan2(Math.sin(twist), Math.cos(twist));
  // A little hysteresis past square, so a pure sidestep does not flicker.
  const backward = Math.abs(twist) > Math.PI / 2 + 0.1;
  if (backward) twist -= Math.sign(twist) * Math.PI;
  return { twist, backward };
}
