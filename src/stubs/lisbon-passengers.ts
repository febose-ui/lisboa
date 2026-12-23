import type { PedestrianSimulation } from "../ai/peds";
import type { Vec3 } from "../contracts";

interface TramAtStop {
  readonly id: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly halfWidth: number;
  readonly station?: string;
}

interface Rider {
  readonly id: string;
  crowd?: PedestrianSimulation;
  readonly heading: number;
  readonly boardedAt: string;
}

const CAPACITY = 3;

/** Keeps passenger identities across stops and across eviction of their source tile. */
export function createTramPassengers() {
  const cabins = new Map<string, { station?: string; riders: Rider[]; alighted: Set<string> }>();
  let boardings = 0;
  let alightings = 0;
  return {
    update(trams: readonly TramAtStop[], crowds: readonly PedestrianSimulation[]) {
      // A rider reserves a place in a loaded crowd. Once the source leaves
      // streaming range, keep only the ticket, never its entire nav graph.
      for (const cabin of cabins.values()) {
        for (const rider of cabin.riders) {
          if (!rider.crowd || crowds.includes(rider.crowd)) continue;
          rider.crowd.despawn(rider.id);
          delete rider.crowd;
        }
      }
      for (const tram of trams) {
        let cabin = cabins.get(tram.id);
        if (!cabin) {
          cabin = { riders: [], alighted: new Set() };
          cabins.set(tram.id, cabin);
        }
        if (!tram.station) {
          cabin.station = undefined;
          continue;
        }
        const side = tram.halfWidth + 2.4;
        const platform = {
          x: tram.position.x + Math.cos(tram.heading) * side,
          z: tram.position.z - Math.sin(tram.heading) * side,
        };
        let stop: { crowd: PedestrianSimulation; position: Vec3 } | undefined;
        let gap = 12;
        for (const crowd of crowds) {
          const node = crowd.nav.nearest(platform, gap);
          if (!node || Math.abs(node.position.y - tram.position.y) > 2) continue;
          stop = { crowd, position: node.position };
          gap = Math.hypot(node.position.x - platform.x, node.position.z - platform.z);
        }
        if (cabin.station !== tram.station) {
          cabin.alighted.clear();
          cabin.station = tram.station;
        }
        if (!stop) continue;
        cabin.riders = cabin.riders.filter((rider) => {
          if (rider.boardedAt === tram.station) return true;
          if (rider.crowd === stop.crowd) {
            rider.crowd.setRiding(rider.id, false, stop.position);
          } else {
            if (stop.crowd.population >= stop.crowd.maxPedestrians) return true;
            stop.crowd.spawn({ id: rider.id, position: stop.position, heading: rider.heading });
            rider.crowd?.despawn(rider.id);
          }
          cabin.alighted.add(rider.id);
          alightings += 1;
          return false;
        });
        if (cabin.riders.length >= CAPACITY) continue;
        for (const crowd of crowds) {
          for (const person of crowd.agents()) {
            const { id, position, activity, heading } = person.state;
            if (
              activity === "ride" ||
              activity === "react" ||
              activity === "stumble" ||
              cabin.alighted.has(id)
            )
              continue;
            if (
              Math.hypot(position.x - platform.x, position.z - platform.z) >= 8 ||
              Math.abs(position.y - tram.position.y) > 2
            )
              continue;
            if (crowd.setRiding(id, true, tram.position)) {
              cabin.riders.push({ id, crowd, heading, boardedAt: tram.station });
              boardings++;
              break;
            }
          }
          if (cabin.riders.length >= CAPACITY) break;
        }
      }
    },
    get state() {
      const active = [...cabins.entries()].flatMap(([tramId, cabin]) =>
        cabin.riders.map((rider) => ({ tramId, pedestrianId: rider.id })),
      );
      return { active, boardings, alightings };
    },
  };
}
