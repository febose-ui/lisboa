import type { PlayerState } from "../contracts";

/** Blend fixed simulation poses for displays that render between simulation ticks. */
export function renderPlayerPose(
  previous: PlayerState,
  current: PlayerState,
  fraction: number,
): PlayerState {
  const from = previous.position;
  const to = current.position;
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = to.z - from.z;
  if (x * x + y * y + z * z > 1 || previous.mode !== current.mode) return current;
  const heading = Math.atan2(
    Math.sin(current.heading - previous.heading),
    Math.cos(current.heading - previous.heading),
  );
  if (x === 0 && y === 0 && z === 0 && Math.abs(heading) < 1e-8) return current;
  return {
    ...current,
    position: { x: from.x + x * fraction, y: from.y + y * fraction, z: from.z + z * fraction },
    heading: previous.heading + heading * fraction,
  };
}
