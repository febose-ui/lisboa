import type { Vec2 } from "../contracts";

export interface Autopilot {
  path: readonly Vec2[];
  speed: number;
  offset: number;
  index: number;
}

function projectOnRoute(pilot: Autopilot, p: Vec2) {
  const { path } = pilot;
  let segment = Math.max(0, pilot.index - 1);
  let fraction = 0;
  let nearest = Infinity;
  for (let i = segment; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    if (!length2) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length2));
    const d = Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
    if (d > nearest) break;
    nearest = d;
    segment = i;
    fraction = t;
  }
  pilot.index = Math.max(pilot.index, segment + (fraction >= 0.5 ? 1 : 0));
  return { segment, fraction };
}

function pursuitTarget(pilot: Autopilot, p: Vec2, speed: number) {
  const { path, offset } = pilot;
  const { segment, fraction } = projectOnRoute(pilot, p);
  const lookahead = 3.5 + speed * 0.52;
  const deceleration = 4;
  const horizon = lookahead + (speed * speed) / (2 * deceleration);
  let limit = pilot.speed;
  let distance = 0;
  let goal = path.at(-1)!;
  let previous: Vec2 | undefined;
  let i = segment;
  for (; i < path.length - 1 && distance < horizon; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (!length) continue;
    const x = (b.x - a.x) / length;
    const z = (b.z - a.z) / length;
    if (previous) {
      const bend = Math.hypot(x - previous.x, z - previous.z);
      const cornerSpeed = 6 / Math.max(0.1, bend);
      limit = Math.min(
        limit,
        Math.sqrt(cornerSpeed ** 2 + 2 * deceleration * Math.max(0, distance - 4)),
      );
    }
    previous = { x, z };
    const end = distance + length * (i === segment ? 1 - fraction : 1);
    if (distance < lookahead) {
      const back = Math.max(0, end - lookahead);
      goal = { x: b.x - x * back - z * offset, z: b.z - z * back + x * offset };
    }
    distance = end;
  }
  const final = i === path.length - 1;
  if (final) limit = Math.min(limit, Math.sqrt(2 * deceleration * distance));
  return { goal, limit, done: final && distance <= 1.5 && pilot.index >= path.length - 2 };
}

/** QA autopilot: pure pursuit along a polyline at a target speed (m/s). */
export function autopilotCommand(
  pilot: Autopilot,
  state: { position: Vec2; heading: number; speedMps: number },
) {
  const p = state.position;
  const speed = Math.abs(state.speedMps);
  const { goal, limit, done } = pursuitTarget(pilot, p, speed);
  const desired = Math.atan2(-(goal.x - p.x), -(goal.z - p.z));
  let diff = desired - state.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const curveSpeed = Math.min(limit, pilot.speed / (1 + Math.abs(diff) * 3));
  return {
    steer: Math.max(-1, Math.min(1, -diff * 2.4)),
    throttle: done ? 0 : Math.max(0, Math.min(1, (curveSpeed - speed) * 0.6)),
    brake: done || speed > curveSpeed + 0.6,
  };
}
