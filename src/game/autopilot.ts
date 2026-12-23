import type { Vec2 } from "../contracts";
export interface Autopilot {
  path: readonly Vec2[];
  speed: number;
  offset: number;
  index: number;
}
/** QA autopilot: pure pursuit along a polyline at a target speed (m/s). */
export function autopilotCommand(
  pilot: Autopilot,
  state: { position: { x: number; z: number }; heading: number; speedMps: number },
) {
  const { path } = pilot;
  const p = state.position;
  // Advance along the path while the next point is closer.
  let best = pilot.index;
  let bestD = Infinity;
  for (let i = pilot.index; i < Math.min(path.length, pilot.index + 40); i++) {
    const d = Math.hypot(path[i]!.x - p.x, path[i]!.z - p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  pilot.index = best;
  const speed = Math.abs(state.speedMps);
  const lookahead = 4.5 + speed * 0.62;
  let travelled = 0;
  let target = path[Math.min(path.length - 1, best + 1)]!;
  let i = best;
  while (i < path.length - 1 && travelled < lookahead) {
    travelled += Math.hypot(path[i + 1]!.x - path[i]!.x, path[i + 1]!.z - path[i]!.z);
    i++;
    target = path[i]!;
  }
  const a = path[Math.max(0, i - 1)]!;
  const b = path[i]!;
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const goal = {
    x: target.x + (-(b.z - a.z) / l) * pilot.offset,
    z: target.z + ((b.x - a.x) / l) * pilot.offset,
  };
  const desired = Math.atan2(-(goal.x - p.x), -(goal.z - p.z));
  let diff = desired - state.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const done = best >= path.length - 2;
  const curveSpeed = pilot.speed / (1 + Math.abs(diff) * 3);
  return {
    steer: Math.max(-1, Math.min(1, -diff * 2.4)),
    throttle: done ? 0 : Math.max(0, Math.min(1, (curveSpeed - speed) * 0.6)),
    brake: done || speed > curveSpeed + 2.1,
  };
}
