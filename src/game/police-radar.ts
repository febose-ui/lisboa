import type { GameRuntime } from "./runtime";
import type { RadarBlip } from "../ui/pursuit-hud";

export function createRadarBlips(runtime: GameRuntime) {
  const { play, garageSites, interiors, traffic, roadMap } = runtime;
  /** The player's parked car, police cars while wanted, and the map waypoint. */
  function radarBlips(driving: boolean, wanted: number) {
    const blips: RadarBlip[] = [];
    // While wanted, the repaint garages show on the radar rim.
    if (wanted > 0)
      for (const garage of garageSites?.garages ?? [])
        blips.push({ x: garage.door.x, z: garage.door.z, kind: "garage" });
    if (wanted > 0)
      for (const place of interiors?.places ?? [])
        if (place.kind === "safehouse")
          blips.push({ x: place.door.x, z: place.door.z, kind: "safehouse" });
    if (!driving && play.motor) blips.push({ ...play.motor.state.position, kind: "car" });
    if (wanted > 0)
      for (const car of traffic?.snapshots ?? [])
        if (car.type === "police") blips.push({ ...car.position, kind: "police" });
    const waypoint = roadMap?.waypoint;
    if (waypoint) blips.push({ ...waypoint.position, kind: "waypoint" });
    return blips;
  }

  return { radarBlips };
}
