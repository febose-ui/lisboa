import type { GameRuntime } from "./runtime";
import type { MissionFrame } from "../gameplay/lisbon-story";
import { safeGroundPoint } from "./placement";
import { parked } from "./runtime";
export function createTravel(runtime: GameRuntime) {
  const { play, streamer, landmarks, player, chase, roadMap, flash, tr, groundHeight, game } =
    runtime;
  async function restoreMissionCheckpoint(frame: MissionFrame) {
    if (play.travelling || play.ride || play.ridingBica) return false;
    play.travelling = true;
    try {
      await streamer.update(frame.position);
      landmarks?.refresh(frame.position);
      play.lastStreamFocus = frame.position;
      play.autopilot = undefined;
      if ((frame.mode === "drive" || frame.mode === "taxi") && play.motor) {
        play.motor.repair();
        if (!play.vehicle.state.driverId) play.vehicle.enter("player");
        play.motor.reset(
          { ...frame.position, y: frame.position.y - play.motor.spec.rideHeight },
          frame.heading,
        );
      } else {
        if (play.vehicle.state.driverId) {
          play.vehicle.exit("player");
          play.motor?.setInputs(parked);
        }
        player.teleport(frame.position, frame.heading);
        if (chase) chase.yaw = frame.heading;
      }
      return true;
    } finally {
      play.travelling = false;
    }
  }
  /** Fast travel to the map waypoint, streaming the destination before landing. */
  async function travelToWaypoint() {
    const waypoint = roadMap?.waypoint;
    if (play.travelling || play.ridingBica || play.ride) return;
    if (!waypoint) {
      flash(
        tr(
          "Set a waypoint on the map first (M, then click a street)",
          "Marque primeiro um destino no mapa (M e depois clique numa rua)",
        ),
      );
      return;
    }
    play.travelling = true;
    flash(tr("Travelling…", "A viajar…"));
    try {
      const goal = { x: waypoint.position.x, y: 0, z: waypoint.position.z };
      await streamer.update(goal);
      play.lastStreamFocus = goal;
      const ground = { ...goal, y: groundHeight(goal) };
      const side = { x: Math.cos(waypoint.heading) * 2.6, z: -Math.sin(waypoint.heading) * 2.6 };
      if (play.vehicle.state.driverId === "player") {
        play.motor?.reset(ground, waypoint.heading);
      } else {
        player.teleport(ground, waypoint.heading);
        if (chase) chase.yaw = waypoint.heading;
        // Bring the car along so the player can drive on from the waypoint.
        const parked = safeGroundPoint(
          streamer.loaded.values(),
          { x: goal.x + side.x, z: goal.z + side.z },
          waypoint.heading,
        );
        play.motor?.reset({ ...parked, y: groundHeight({ ...parked, y: 0 }) }, parked.heading);
      }
      game.dataset.travel = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
      roadMap?.clearWaypoint();
      flash(tr("Arrived at the waypoint", "Chegou ao destino"));
    } finally {
      play.travelling = false;
    }
  }

  return { restoreMissionCheckpoint, travelToWaypoint };
}
