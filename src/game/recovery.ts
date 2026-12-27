import { deckLanding, groundLanding } from "./ground-landing";
import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";
import { insideBuilding, nearestRoad, stuckInBuilding } from "./placement";

const BESIDE_ON_DECK = [0, 3, -3, 6, -6].flatMap((z) =>
  [0, 1.5, -1.5, 3, -3].map((x) => ({ x, z })),
);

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
  const marks: { position: Vec3; heading: number }[] = [];
  const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

  function recoverThroughSpawn(reset: (position: Vec3, heading: number) => void, vehicle: boolean) {
    if (play.travelling) return;
    play.travelling = true;
    void streamer
      .update(spawn)
      .then(() => {
        const safe = groundLanding(runtime, spawn, heading, vehicle);
        if (!safe) throw new Error("No free ground at spawn");
        play.lastStreamFocus = safe.position;
        reset(safe.position, safe.heading);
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
    // Rolled over on a viaduct, the nearest street is under it.
    const deck = deckLanding(runtime, v.position, v.heading, true, {
      level: v.position.y,
      drop: 3,
      offsets: BESIDE_ON_DECK,
    });
    if (deck) {
      reset(deck.position, deck.heading);
      return;
    }
    const road = nearestRoad(streamer.loaded.values(), v.position, {
      groundOnly: true,
      maxDistance: 300,
    });
    const spot = road ?? remembered?.position ?? v.position;
    const yaw = road?.heading ?? remembered?.heading ?? v.heading;
    const safe = groundLanding(
      runtime,
      spot,
      Math.cos(yaw - v.heading) < 0 ? yaw + Math.PI : yaw,
      true,
    );
    if (safe) reset(safe.position, safe.heading);
    else recoverThroughSpawn(reset, true);
  }
  function recoverPlayer(message: string, water: boolean) {
    const p = player.state.position;
    const reset = (position: Vec3, yaw: number) => {
      marks.length = 0;
      player.teleport(position, yaw);
      if (chase) {
        chase.yaw = yaw;
        chase.snap(player.state);
      }
      recoveries++;
      flash(message);
    };
    for (const { position, heading } of water ? marks : marks.slice(-1)) {
      if (distance(position, p) >= 18 || terrain.getHeightAt(position.x, position.z) === undefined)
        continue;
      const deck = contacts?.deckSupport(position.x, position.z, position.y);
      if (deck && Math.abs(deck.height - position.y) < 0.5) {
        const support = { ...position, y: deck.height };
        if (!submerged(support, 0)) return reset(support, heading);
      }
      if (water) {
        const landing = groundLanding(runtime, position, heading, false);
        if (landing && !landing.snapped && !submerged(landing.position, 0))
          return reset(landing.position, landing.heading);
      }
    }
    const spot =
      nearestRoad(streamer.loaded.values(), p, { groundOnly: true, maxDistance: 300 }) ??
      marks.at(-1)?.position ??
      spawn;
    const safe = groundLanding(runtime, spot, player.state.heading, false);
    if (!safe || submerged(safe.position, 0)) recoverThroughSpawn(reset, false);
    else reset(safe.position, safe.heading);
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
    if (driving || play.travelling || play.ridingBica || play.ride) marks.length = 0;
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
      const water = submerged(p, 0.25);
      if (inWall || water || p.y < (ground ?? -10) - 5)
        recoverPlayer(tr("Back on the street", "De volta à rua"), water);
      else if (walker.motion.grounded && ground !== undefined && !submerged(p, 0)) {
        const last = marks.at(-1);
        if (last && distance(last.position, p) < 1.5) return;
        if (last && distance(last.position, p) >= 18) marks.length = 0;
        marks.push({ position: { ...p }, heading: player.state.heading });
        if (marks.length > 3) marks.shift();
      }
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
