import { coverTravel } from "./travel-reveal";
import { actionPrompt } from "../ui/play-labels";
import type { GameRuntime } from "./runtime";
import type { MissionFrame } from "../gameplay/lisbon-story";
import { groundLanding, travelLanding } from "./ground-landing";
import { parked } from "./runtime";
export function createTravel(runtime: GameRuntime) {
  const { play, streamer, landmarks, player, chase, roadMap, flash, tr, terrain, game } = runtime;
  /** The trip has already unloaded the street underneath whoever stays behind. */
  async function stayHere() {
    const { state } = play.vehicle.state.driverId === "player" ? play.vehicle : player;
    await streamer.update(state.position);
    landmarks?.refresh(state.position);
    play.lastStreamFocus = state.position;
  }
  async function restoreMissionCheckpoint(frame: MissionFrame) {
    if (play.travelling || play.ride || play.ridingBica) return false;
    runtime.visit?.leave();
    play.travelling = true;
    try {
      await streamer.update(frame.position);
      landmarks?.refresh(frame.position);
      const driving = (frame.mode === "drive" || frame.mode === "taxi") && !!play.motor;
      const feetY = frame.position.y - (driving && play.motor ? play.motor.spec.rideHeight : 0);
      // A checkpoint on a bridge carries its actual deck elevation. Do not
      // project it onto the riverbed or relocate it onto a road below.
      const surface = terrain.getHeightAt(frame.position.x, frame.position.z);
      // Near the Almada abutment the terrain closes to within a metre of
      // the deck. A saved wheel contact is stronger evidence than that gap.
      const onDeck = (driving && frame.onDeck) || (surface !== undefined && feetY > surface + 2);
      const safe = onDeck
        ? { position: { ...frame.position, y: feetY }, heading: frame.heading }
        : groundLanding(runtime, frame.position, frame.heading, driving);
      if (!safe) {
        await stayHere();
        return false;
      }
      play.lastStreamFocus = safe.position;
      play.autopilot = undefined;
      if (driving && play.motor) {
        play.motor.repair();
        if (!play.vehicle.state.driverId) play.vehicle.enter("player");
        play.motor.reset(safe.position, safe.heading);
      } else {
        if (play.vehicle.state.driverId) {
          play.vehicle.exit("player");
          play.motor?.setInputs(parked);
        }
        player.teleport(safe.position, safe.heading);
        if (chase) chase.yaw = safe.heading;
      }
      return true;
    } finally {
      play.travelling = false;
    }
  }
  /** Fast travel to the map waypoint, streaming the destination before landing. */
  async function travelToWaypoint() {
    const waypoint = roadMap?.waypoint;
    if (play.travelling) return;
    if (play.ridingBica || play.ride) {
      flash(tr("Get off at a stop before travelling", "Saia numa paragem antes de viajar"));
      return;
    }
    if ((runtime.missions?.wanted.level ?? 0) > 0) {
      flash(tr("Lose the police before travelling", "Despiste a polícia antes de viajar"));
      return;
    }
    if (runtime.visit?.state.active || runtime.interiors?.inside) {
      flash(tr("Return to the street before travelling", "Volte à rua antes de viajar"));
      return;
    }
    if (!waypoint) {
      flash(actionPrompt("waypoint", tr));
      return;
    }
    play.travelling = true;
    roadMap?.close();
    const veil = coverTravel(runtime);
    let arrived = false;
    flash(tr("Travelling…", "A viajar…"));
    try {
      const goal = { x: waypoint.position.x, y: 0, z: waypoint.position.z };
      await streamer.update(goal);
      const driving = play.vehicle.state.driverId === "player";
      const safe = travelLanding(runtime, goal, waypoint.heading, driving);
      if (!safe) {
        await stayHere();
        flash(tr("No clear ground at the waypoint", "Sem espaço livre no destino"));
        return;
      }
      play.lastStreamFocus = safe.position;
      if (driving) {
        play.motor?.reset(safe.position, safe.heading);
      } else {
        player.teleport(safe.position, safe.heading);
        if (chase) chase.yaw = safe.heading;
        // Bring the car along without parking it over the walking player.
        const side = (play.motor?.spec.halfExtents.x ?? 1) + 1.6;
        const parking = travelLanding(
          runtime,
          {
            x: safe.position.x + Math.cos(safe.heading) * side,
            z: safe.position.z - Math.sin(safe.heading) * side,
          },
          safe.heading,
          true,
          safe.position,
        );
        if (parking) play.motor?.reset(parking.position, parking.heading);
      }
      await veil.reveal();
      arrived = true;
      game.dataset.travel = `${goal.x.toFixed(0)},${goal.z.toFixed(0)}`;
      roadMap?.clearWaypoint();
      flash(tr("Arrived at the waypoint", "Chegou ao destino"));
    } finally {
      if (!arrived) veil.cancel();
      play.travelling = false;
    }
  }

  return { restoreMissionCheckpoint, travelToWaypoint };
}
