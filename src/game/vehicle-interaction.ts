import { VEHICLES_PT } from "../ui/play-labels";
import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";
import { HIRE_RANKS } from "../gameplay/lisbon-jobs";
import { fitRankSpot } from "../stubs/lisbon-ranks";
import { insideBuilding } from "./placement";
import { flatTyreNote } from "./vehicle-gunfire";
import { parked } from "./runtime";
export function createVehicleInteraction(runtime: GameRuntime) {
  const {
    play,
    owned,
    traffic,
    headlampBeam,
    motorPool,
    walker,
    contacts,
    groundHeight,
    streamer,
    player,
    chase,
    events,
    flash,
    starter,
    motors,
    street,
    software,
    scene,
  } = runtime;
  function selectMotor(next: NonNullable<typeof play.motor>) {
    play.motor = next;
    play.vehicle = next;
    play.motorVisual = owned.get(next.id)?.visual ?? traffic?.visual(next.id);
    if (headlampBeam && play.motorVisual) {
      headlampBeam.position.z = -next.spec.halfExtents.z - 0.18;
      play.motorVisual.group.add(headlampBeam, headlampBeam.target);
    }
    play.autopilot = undefined;
  }

  function nearestEnterable(point: Vec3) {
    let best: NonNullable<typeof play.motor> | undefined;
    let bestDistance = Infinity;
    for (const candidate of motorPool?.values() ?? []) {
      const { position, heading, driverId, integrity } = candidate.state;
      if (driverId || integrity <= 0 || Math.abs(position.y - point.y) > 2.2) continue;
      const x = point.x - position.x;
      const z = point.z - position.z;
      const { halfExtents } = candidate.spec;
      const lateral = Math.abs(x * Math.cos(heading) - z * Math.sin(heading));
      const along = Math.abs(x * Math.sin(heading) + z * Math.cos(heading));
      const distance = Math.hypot(
        Math.max(0, lateral - halfExtents.x),
        Math.max(0, along - halfExtents.z),
      );
      if (distance > 2.6 || distance >= bestDistance) continue;
      best = candidate;
      bestDistance = distance;
    }
    return best;
  }
  function interactWithCar() {
    if (play.travelling) return;
    if (play.ridingBica || play.ride) return;
    if (walker?.motion.action === "knockdown" || walker?.motion.climbing) return;
    if (play.vehicle.state.driverId) {
      let exit = play.vehicle.exit("player");
      if (play.motor) play.motor.setInputs(parked);
      const { position, heading } = play.vehicle.state;
      if (exit) {
        const other = { x: 2 * position.x - exit.x, y: exit.y, z: 2 * position.z - exit.z };
        const pose = play.motor?.pose;
        const deck = pose && contacts?.deckSupport(position.x, position.z, pose.groundPosition.y);
        if (deck) {
          for (const point of [exit, other, pose.groundPosition]) {
            const support = contacts?.deckSupport(point.x, point.z, deck.height);
            if (support) {
              exit = { ...point, y: support.height };
              break;
            }
          }
        } else if (
          exit.y < groundHeight(exit) + 4 &&
          insideBuilding(streamer.loaded.values(), exit)
        ) {
          exit = { ...other, y: groundHeight(other) };
        }
      }
      if (exit) player.teleport(exit, heading);
      if (chase) chase.yaw = player.state.heading;
      return;
    }
    const p = player.state.position;
    if (motorPool) {
      const next = nearestEnterable(p);
      if (!next?.enter("player")) return;
      if (traffic?.claim(next))
        events.emit("vehicle:commandeer", {
          actorId: "player",
          vehicleId: next.id,
          position: next.state.position,
        });
      selectMotor(next);
      const { tr } = runtime;
      flash(tr(next.spec.label, VEHICLES_PT[next.spec.type]) + flatTyreNote(next, tr));
      return;
    }
    const v = play.vehicle.state.position;
    if (Math.hypot(p.x - v.x, p.z - v.z) <= 4) play.vehicle.enter("player");
  }
  /**
   * A new game parks the hatchback at the kerb of the street in front of the
   * north arcade, facing west towards Rua do Arsenal and Chiado (R7 C8). It used
   * to start on the open square among the crowd, so the first drive ran people
   * over. The player walks to the arch for the envelope and finds it there.
   */
  function parkStarterCarForFirstMission() {
    if (!play.motor || play.motor !== starter || play.vehicle.state.driverId) return;
    const kerb = { x: -40.9, y: 0, z: -61.9 };
    play.motor.reset({ ...kerb, y: groundHeight(kerb) }, 1.867);
  }
  /** Parks the rank taxi and tuk-tuk at their kerbs once their streets load (R7 C11). */
  function spawnRanks(focus: Vec3) {
    if (!motorPool || !motors) return;
    for (const rank of HIRE_RANKS) {
      if (owned.has(rank.id)) continue;
      if (Math.hypot(rank.anchor.x - focus.x, rank.anchor.z - focus.z) > 260) continue;
      const spot = fitRankSpot(rank.anchor, streamer.loaded.values());
      if (!spot) continue;
      const y = street.getHeightAt(spot.x, spot.z);
      if (y === undefined) continue;
      const handle = motorPool.spawn({
        id: rank.id,
        type: rank.type,
        position: { x: spot.x, y: y + 0.2, z: spot.z },
        heading: spot.heading,
      });
      const visual = motors.createVehicleVisual(rank.type, { castShadow: !software });
      scene.add(visual.group);
      owned.set(rank.id, { handle, visual });
    }
  }

  return {
    selectMotor,
    nearestEnterable,
    interactWithCar,
    parkStarterCarForFirstMission,
    spawnRanks,
  };
}
