import { Ray } from "three";
import type { Vec3 } from "../contracts";
import type { AudioCueName } from "../audio";
import type { VehicleHandle } from "../vehicles";
import type { BulletStrike } from "../vehicles/bullet-visual";
import { bulletWear, type VehiclePart } from "../vehicles/gunfire";
import type { VehicleVisual } from "../vehicles/visual";
import type { WeaponSpec } from "../weapons";
import type { GameRuntime } from "./runtime";

export interface VehicleTarget {
  readonly vehicle: VehicleHandle;
  readonly visual: VehicleVisual;
  readonly strike: BulletStrike;
}

/** What the player should see and hear where a bullet met a car. */
export type VehicleEffect = "sparks" | "crack" | "shatter" | "burst" | "none";

const CUES: Readonly<Record<VehicleEffect, AudioCueName | undefined>> = {
  sparks: "bullet-metal",
  crack: "glass-crack",
  shatter: "glass-break",
  burst: "tyre-burst",
  none: undefined,
};

/** Dents, flat tyres, bullet holes or a tired engine. */
export function needsRepair(vehicle: VehicleHandle, visual?: VehicleVisual) {
  const { marks = 0, broken = 0, cracked = 0 } = visual?.bulletDamage ?? {};
  return (
    vehicle.state.integrity < 0.97 || vehicle.flats.some(Boolean) || marks + broken + cracked > 0
  );
}

/**
 * Bullets against cars. The physics body is a low box that ends at the window
 * line, so shots look past every car body and meet the drawn one instead.
 */
export function createVehicleGunfire(runtime: GameRuntime) {
  const { play, motorPool, owned, traffic, audio, flash, tr } = runtime;
  const ray = new Ray();
  const stats = { panels: 0, engines: 0, glass: 0, lamps: 0, tyres: 0, disabled: 0 };

  function* cars(from: Vec3, range: number) {
    for (const vehicle of motorPool?.values() ?? []) {
      const { position } = vehicle.state;
      if (Math.hypot(position.x - from.x, position.z - from.z) > range + 8) continue;
      const visual = owned.get(vehicle.id)?.visual ?? traffic?.visual(vehicle.id);
      if (visual) yield { vehicle, visual };
    }
  }
  function aim(from: Vec3, along: Vec3) {
    ray.origin.set(from.x, from.y, from.z);
    ray.direction.set(along.x, along.y, along.z);
  }

  return {
    stats,
    /** Roughly how far away the first car is, for the pose of an aimed weapon. */
    distance(from: Vec3, along: Vec3, range: number) {
      aim(from, along);
      let best: number | undefined;
      for (const { visual } of cars(from, range))
        best = visual.boxDistance(ray, best ?? range) ?? best;
      return best;
    },
    find(from: Vec3, along: Vec3, range: number): VehicleTarget | undefined {
      aim(from, along);
      let best: VehicleTarget | undefined;
      for (const { vehicle, visual } of cars(from, range)) {
        const strike = visual.strike(ray, best?.strike.distance ?? range);
        if (strike) best = { vehicle, visual, strike };
      }
      return best;
    },
    hit({ vehicle, visual, strike }: VehicleTarget, weapon: Pick<WeaponSpec, "panelDamage">) {
      const { part, wheel } = strike;
      const before = vehicle.state.integrity;
      const result = visual.bulletHit(strike);
      let effect: VehicleEffect =
        result === "crack" || result === "lamp"
          ? "crack"
          : result === "shatter"
            ? "shatter"
            : part === "rider"
              ? "none"
              : "sparks";
      if (part === "tyre" && wheel !== undefined)
        effect = vehicle.burstTyre(wheel) ? "burst" : "none";
      const after = vehicle.damage(bulletWear(part, weapon.panelDamage));
      count(part, effect);
      const at = { x: strike.point.x, y: strike.point.y, z: strike.point.z };
      const cue = CUES[effect];
      if (cue) audio?.cue(cue, 1, at);
      if (before > 0 && after === 0) {
        stats.disabled++;
        if (vehicle === play.motor) flash(tr("Engine destroyed", "Motor destruído"));
      } else if (effect === "burst" && vehicle === play.motor)
        flash(tr("Flat tyre · garages can fix it", "Pneu furado · uma oficina pode arranjá-lo"));
      traffic?.alarm(vehicle.id);
      return effect;
    },
  };

  function count(part: VehiclePart, effect: VehicleEffect) {
    if (part === "glass") stats.glass++;
    else if (part === "lamp") stats.lamps++;
    else if (part === "engine") stats.engines++;
    else if (part === "body") stats.panels++;
    else if (effect === "burst") stats.tyres++;
  }
}

/** The entry label for a car, with the warning a driver would want. */
export const flatTyreNote = (vehicle: VehicleHandle, tr: GameRuntime["tr"]) =>
  vehicle.flats.some(Boolean) ? ` · ${tr("flat tyre", "pneu furado")}` : "";
