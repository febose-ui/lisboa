import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";
import { insideBuilding, nearestRoad, stuckInBuilding } from "./placement";

export function createRecovery(runtime: GameRuntime) {
  const {
    play,
    streamer,
    spawn,
    terrain,
    heading,
    flash,
    tr,
    player,
    chase,
    contacts,
    world,
    streamed,
    walker,
  } = runtime;
  let safeVehicle: { id: string; position: Vec3; heading: number; onDeck: boolean } | undefined;
  let safePlayer = player.state.position;

  function recoverThroughSpawn(reset: (position: Vec3, heading: number) => void) {
    if (play.travelling) return;
    play.travelling = true;
    void streamer
      .update(spawn)
      .then(() => {
        const y = terrain.getHeightAt(spawn.x, spawn.z);
        if (y === undefined) return;
        play.lastStreamFocus = spawn;
        reset({ ...spawn, y }, heading);
      })
      .catch(() =>
        flash(
          tr(
            "Could not load a recovery point",
            "Não foi possível carregar um ponto de recuperação",
          ),
        ),
      )
      .finally(() => {
        play.travelling = false;
      });
  }

  /** Use the recent deck pose or the nearest loaded road for vehicle recovery. */
  function recoverVehicle(message: string) {
    const recovering = play.motor;
    if (!recovering) return;
    const v = play.vehicle.state;
    const reset = (position: Vec3, yaw: number) => {
      if (play.motor !== recovering || recovering.disposed) return;
      recovering.reset(position, yaw);
      recoveries++;
      flash(message);
    };
    const remembered = safeVehicle?.id === recovering.id ? safeVehicle : undefined;
    if (
      remembered?.onDeck &&
      Math.hypot(v.position.x - remembered.position.x, v.position.z - remembered.position.z) < 18 &&
      terrain.getHeightAt(remembered.position.x, remembered.position.z) !== undefined
    ) {
      reset(remembered.position, remembered.heading);
      return;
    }
    const road = nearestRoad(streamer.loaded.values(), v.position, {
      groundOnly: true,
      maxDistance: 300,
    });
    const spot = road ?? remembered?.position;
    if (spot) {
      const y = terrain.getHeightAt(spot.x, spot.z);
      if (y !== undefined) {
        const yaw = road?.heading ?? remembered?.heading ?? v.heading;
        reset({ x: spot.x, y, z: spot.z }, Math.cos(yaw - v.heading) < 0 ? yaw + Math.PI : yaw);
        return;
      }
    }
    const y = terrain.getHeightAt(v.position.x, v.position.z);
    if (y !== undefined && !insideBuilding(streamer.loaded.values(), v.position))
      reset({ ...v.position, y }, v.heading);
    else recoverThroughSpawn(reset);
  }
  function recoverPlayer(message: string) {
    const p = player.state.position;
    const reset = (position: Vec3, yaw: number) => {
      player.teleport(position, yaw);
      if (chase) {
        chase.yaw = yaw;
        chase.snap(player.state);
      }
      recoveries++;
      flash(message);
    };
    const deck = contacts?.deckSupport(safePlayer.x, safePlayer.z, safePlayer.y);
    if (deck && Math.hypot(safePlayer.x - p.x, safePlayer.z - p.z) < 18) {
      reset({ ...safePlayer, y: deck.height }, player.state.heading);
      return;
    }
    const spot =
      nearestRoad(streamer.loaded.values(), p, { groundOnly: true, maxDistance: 300 }) ??
      safePlayer;
    const y = terrain.getHeightAt(spot.x, spot.z);
    if (y === undefined) recoverThroughSpawn(reset);
    else reset({ x: spot.x, y, z: spot.z }, player.state.heading);
  }
  let recoveries = 0;
  const recoveryLog: { reason: string; x: number; y: number; z: number }[] = [];
  let wallStrikes = 0;
  let watchdogTimer = 0;
  const submerged = (position: Vec3, depth = 0.9) => {
    const environment = world?.environment;
    return (
      environment !== undefined &&
      position.y < environment.state.waterLevel - depth &&
      environment.shoreField?.isWater(position.x, position.z) === true
    );
  };
  /** Catches the car or the player under the terrain or inside a building footprint. */
  function watchdog(seconds: number, driving: boolean) {
    watchdogTimer += seconds;
    if (watchdogTimer < 0.5 || play.travelling || play.ridingBica || play.ride || !streamed) return;
    watchdogTimer = 0;
    const pose = play.motor?.pose;
    if (play.motor && pose) {
      const ground = terrain.getHeightAt(pose.position.x, pose.position.z);
      const fell = ground !== undefined && pose.position.y < ground - 5;
      const tunnel =
        fell &&
        nearestRoad(streamer.loaded.values(), pose.position, {
          maxDistance: 12,
          filter: (edge) => edge.tunnel,
        });
      // Only a car near street level can be stuck inside a footprint: a bridge
      // deck or viaduct legitimately passes over warehouses and houses.
      const onDeck = pose.wheels.some(
        (wheel) =>
          wheel.contact &&
          wheel.contactColliderHandle !== undefined &&
          contacts?.isDeck(wheel.contactColliderHandle),
      );
      const atStreet = ground !== undefined && pose.position.y < ground + 4 && !onDeck;
      // A footprint hit must persist across two checks (one second) so a car
      // brushing a corner or crossing a mapped passage is never pulled out.
      const inFootprint =
        driving && atStreet && stuckInBuilding(streamer.loaded.values(), pose.position);
      wallStrikes = inFootprint ? wallStrikes + 1 : 0;
      const inWall = wallStrikes >= 2;
      const missingBelowMap = driving && ground === undefined && pose.position.y < -15;
      const water = driving && submerged(pose.position);
      const reason =
        fell && !tunnel
          ? "fell"
          : missingBelowMap
            ? "missing-ground"
            : water
              ? "water"
              : inWall
                ? "building"
                : undefined;
      if (reason) {
        recoveryLog.push({ reason, x: pose.position.x, y: pose.position.y, z: pose.position.z });
        if (recoveryLog.length > 20) recoveryLog.shift();
        wallStrikes = 0;
        recoverVehicle(tr("Recovered the car", "Veículo recuperado"));
      } else if (
        driving &&
        !fell &&
        !inFootprint &&
        pose.up.y > 0.5 &&
        pose.wheels.filter((wheel) => wheel.contact).length >= 2
      )
        safeVehicle = {
          id: play.motor.id,
          position: pose.groundPosition,
          heading: play.motor.state.heading,
          onDeck,
        };
    }
    if (!driving && walker) {
      const p = player.state.position;
      const ground = terrain.getHeightAt(p.x, p.z);
      const inWall =
        ground !== undefined && p.y < ground + 4 && insideBuilding(streamer.loaded.values(), p);
      if (inWall || submerged(p, 0.25) || p.y < (ground ?? -10) - 5)
        recoverPlayer(tr("Back on the street", "De volta à rua"));
      else if (walker.motion.grounded && ground !== undefined) safePlayer = p;
    }
  }
  /** Rights the car in place, as when it has rolled onto its roof or side. */
  function flipCar() {
    const v = play.vehicle.state;
    const p = player.state.position;
    const near = v.driverId === "player" || Math.hypot(p.x - v.position.x, p.z - v.position.z) <= 6;
    if (!near) return;
    recoverVehicle("Car reset");
  }

  return {
    flipCar,
    watchdog,
    log: recoveryLog,
    get count() {
      return recoveries;
    },
  };
}
