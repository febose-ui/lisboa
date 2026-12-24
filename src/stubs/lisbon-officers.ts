import type { Scene } from "three";
import type { Vec2, Vec3 } from "../contracts";
import { vehicleHitSpeed } from "../game/vehicle-hit";
import type { VehicleHandle } from "../vehicles";
import { createPedestrianBatch } from "../ai/peds";
import { REACH_HEIGHT_M } from "../gameplay/police";
import {
  createOfficerSquad,
  type Officer,
  type SquadFrame,
  type SquadOptions,
} from "../gameplay/officers";

export interface OfficerProximity {
  readonly distanceM: number;
  readonly speedMps: number;
}

const UNIFORM_COATS = [0x102a43, 0x173d5f, 0x0c2237, 0x1b4668] as const;

/**
 * Simulation and one-draw-call visuals for the uniformed officers who deploy
 * from patrol cars. The dark blue coats are original PSP-inspired uniforms;
 * no real force insignia or logos are used.
 */
export function createLisbonOfficers(scene: Scene, options: SquadOptions = {}) {
  const maxOfficers = options.maxOfficers ?? 4;
  const squad = createOfficerSquad({ ...options, maxOfficers });
  const batch = createPedestrianBatch(
    {
      agents: () => squad.officers,
    },
    {
      capacity: maxOfficers,
      cullDistance: 220,
      scale: 1.02,
      colors: UNIFORM_COATS,
    },
  );
  batch.object3D.name = "Lisbon police officers";
  scene.add(batch.object3D);

  function nearest(suspect: Vec3): OfficerProximity {
    let distanceM = Infinity;
    let speedMps = 0;
    for (const officer of squad.officers) {
      const { state } = officer;
      if (state.activity === "stumble") continue;
      if (Math.abs(state.position.y - suspect.y) > REACH_HEIGHT_M) continue;
      const distance = Math.hypot(state.position.x - suspect.x, state.position.z - suspect.z);
      if (distance >= distanceM) continue;
      distanceM = distance;
      speedMps = Math.hypot(state.velocity.x, state.velocity.z);
    }
    return { distanceM, speedMps };
  }

  return {
    get officers(): Iterable<Officer> {
      return squad.officers;
    },
    get count() {
      return squad.count;
    },
    clear: squad.clear,
    update(delta: number, frame: SquadFrame, focus?: Vec2): OfficerProximity {
      squad.update(delta, frame);
      batch.update(focus ?? frame.suspect, delta);
      return nearest(frame.suspect);
    },
    strike(position: Vec3, heading: number) {
      const hit = squad.strike(position, heading);
      return hit && { pedestrianId: hit.officerId, position: hit.position };
    },
    checkVehicleHit(vehicle: VehicleHandle) {
      const state = vehicle.state;
      if (Math.abs(state.speedMps) < 4.5) return undefined;
      for (const officer of squad.officers) {
        const person = officer.state;
        if (person.activity === "stumble") continue;
        if (
          !vehicleHitSpeed(
            person.position,
            state,
            vehicle.spec.halfExtents,
            vehicle.spec.rideHeight,
          )
        )
          continue;
        const hit = squad.hit(person.position, state.velocity, 1.1);
        if (hit) return { pedestrianId: hit.officerId, position: hit.position };
      }
      return undefined;
    },
  };
}

export type LisbonOfficers = ReturnType<typeof createLisbonOfficers>;
