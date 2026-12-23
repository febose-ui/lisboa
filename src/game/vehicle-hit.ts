import type { VehicleState, Vec3 } from "../contracts";

/** Feet-entering-vehicle test for the on-foot hit response. */
export function vehicleHitSpeed(
  feet: Vec3,
  vehicle: Pick<VehicleState, "position" | "heading" | "velocity">,
  halfExtents: Vec3,
  rideHeight: number,
): number {
  const { position, heading, velocity } = vehicle;
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < 4.5) return 0;
  if (feet.y > position.y + rideHeight + halfExtents.y || feet.y + 1.65 < position.y) return 0;
  const dx = feet.x - position.x;
  const dz = feet.z - position.z;
  if (dx * velocity.x + dz * velocity.z < -0.5 * speed) return 0;
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  if (
    Math.abs(dx * cos - dz * sin) > halfExtents.x + 0.28 ||
    Math.abs(dx * sin + dz * cos) > halfExtents.z + 0.28
  )
    return 0;
  return speed;
}
