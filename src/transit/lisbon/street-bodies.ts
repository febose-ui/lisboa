import type { Vec3 } from "../../contracts";
import type { TrackObstacle } from "./line-service";

/** A person, car or bus in the street. Vehicles bring the footprint a tram has to clear. */
export interface StreetBody {
  readonly position: Vec3;
  readonly heading?: number;
  readonly halfLength?: number;
  readonly halfWidth?: number;
}

interface ParkedVehicle {
  readonly state: { readonly position: Vec3; readonly heading: number };
  readonly spec: { readonly halfExtents: Vec3 };
}

export function vehicleBody({ state, spec }: ParkedVehicle): StreetBody {
  return {
    position: state.position,
    heading: state.heading,
    halfLength: spec.halfExtents.z,
    halfWidth: spec.halfExtents.x,
  };
}

/**
 * Everything the trams share the street with. They wait for the player, on foot
 * or at the wheel, for as long as it takes. Traffic, people and cars left on the
 * rails they nudge aside, so that a car the player abandoned cannot strand a
 * service, least of all the one the player is riding.
 */
export function streetBodies(
  player: Vec3 | ParkedVehicle | undefined,
  left: Iterable<ParkedVehicle>,
  traffic: Iterable<StreetBody>,
  people: Iterable<Vec3>,
) {
  const firm: StreetBody[] = [];
  const soft: StreetBody[] = [...traffic];
  if (player) firm.push("spec" in player ? vehicleBody(player) : { position: player });
  for (const vehicle of left) if (vehicle !== player) soft.push(vehicleBody(vehicle));
  for (const position of people) soft.push({ position });
  return { firm, soft };
}

export function onTrack(body: StreetBody | TrackObstacle): TrackObstacle {
  if (!("position" in body)) return body;
  const { position, heading, halfLength, halfWidth } = body;
  return {
    x: position.x,
    z: position.z,
    ...(heading === undefined ? {} : { heading, halfLength, halfWidth }),
  };
}
