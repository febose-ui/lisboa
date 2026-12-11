import type { VehicleState } from "../../contracts";
import { stopSpeedMps } from "./model";
import type { TrafficObstacle } from "./types";

export function assessTrafficHazards(
  car: VehicleState,
  length: number,
  obstacles: readonly TrafficObstacle[],
) {
  const forwardX = -Math.sin(car.heading);
  const forwardZ = -Math.cos(car.heading);
  const rightX = -forwardZ;
  const rightZ = forwardX;
  const search = Math.max(14, car.speedMps * 1.55 + 8);
  let brakeFor: TrafficObstacle | undefined;
  let pace = Infinity;
  let side = 0;
  let closeBehind = false;
  for (const obstacle of obstacles) {
    if (Math.abs(obstacle.position.y - car.position.y) > 2.8) continue;
    const dx = obstacle.position.x - car.position.x;
    const dz = obstacle.position.z - car.position.z;
    const ahead = dx * forwardX + dz * forwardZ;
    const across = dx * rightX + dz * rightZ;
    const projectedSpeed = obstacle.velocity.x * forwardX + obstacle.velocity.z * forwardZ;
    if (
      obstacle.kind === "player" &&
      ahead < -2 &&
      ahead > -12 &&
      Math.abs(across) < 1.65 &&
      projectedSpeed > car.speedMps + 3
    )
      closeBehind = true;
    const crossing = obstacle.velocity.x * rightX + obstacle.velocity.z * rightZ;
    const predicted =
      across + crossing * Math.min(0.7, Math.max(0, ahead) / Math.max(4, car.speedMps));
    if (
      ahead < -0.5 ||
      ahead > search ||
      Math.min(Math.abs(across), Math.abs(predicted)) > obstacle.halfWidth + 0.95
    )
      continue;
    const gap = Math.max(0, ahead - length / 2 - obstacle.halfLength - 1.6);
    const limit = stopSpeedMps(gap, 4.1) + Math.max(0, projectedSpeed) * 0.85;
    if (limit >= pace) continue;
    pace = limit;
    brakeFor = obstacle;
    side = across;
  }
  const swerve =
    brakeFor?.kind === "player" && pace < 4.5 && Math.abs(side) > 0.3 ? -Math.sign(side) * 0.8 : 0;
  return { pace, brakeFor, swerve, closeBehind };
}
