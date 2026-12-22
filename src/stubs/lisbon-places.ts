import type { ChunkId, Vec2, WorldChunk } from "../contracts";
import { nearestStreet } from "../ui/street-map";

const streetReach = 24;

/** Open squares and monuments whose nearest street would give the wrong name. */
const landmarks = [
  { name: "Praça do Comércio", x: -5, z: 10, radius: 78 },
  { name: "Praça Dom Pedro IV", x: -249, z: -686, radius: 45 },
  { name: "Praça dos Restauradores", x: -451, z: -904, radius: 40 },
  { name: "Praça Marquês de Pombal", x: -1172, z: -1961, radius: 60 },
  { name: "Praça do Duque de Saldanha", x: -722, z: -2903, radius: 40 },
  { name: "Torre de Belém", x: -6870, z: 1715, radius: 130 },
] as const;

/** Names the player's surroundings from the streets in the loaded tiles. */
export function createPlaceNames(loaded: ReadonlyMap<ChunkId, WorldChunk>, start: Vec2) {
  let leftStart = false;
  return {
    /** Undefined keeps the current label, away from any named street. */
    at(point: Vec2): string | undefined {
      // The opening viewpoint has a curated label, so keep it until they set off.
      leftStart ||= Math.hypot(point.x - start.x, point.z - start.z) > 15;
      if (!leftStart) return undefined;
      const landmark = landmarks.find(
        ({ x, z, radius }) => Math.hypot(point.x - x, point.z - z) < radius,
      );
      if (landmark) return `${landmark.name}, Lisboa`;
      let name: string | undefined;
      let nearest = streetReach;
      for (const { bounds, roads } of loaded.values()) {
        if (
          point.x < bounds.minX - streetReach ||
          point.x > bounds.maxX + streetReach ||
          point.z < bounds.minZ - streetReach ||
          point.z > bounds.maxZ + streetReach
        )
          continue;
        const street = nearestStreet(roads, point, nearest);
        if (street.name) {
          nearest = street.distance;
          name = street.name;
        }
      }
      return name && `${name}, Lisboa`;
    },
  };
}
