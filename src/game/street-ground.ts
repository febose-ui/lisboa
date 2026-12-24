import type { TerrainSampler, Vec2 } from "../contracts";

/** Graded streets stand at most this far over the terrain; bridges overhead clear it. */
const HIGHEST_STREET_M = 2.7;

export interface StreetDecks {
  /** Highest deck between `feetY - drop` and a step above `feetY`. */
  deckSupport(
    x: number,
    z: number,
    feetY: number,
    drop?: number,
  ): { readonly height: number } | undefined;
  deckCount(near: Vec2, radius: number): number;
}

export interface StreetGround extends TerrainSampler {
  /**
   * Number of deck surfaces within `radius`. It changes when tiles that carry a
   * street arrive or leave, so callers know to lay their rails again.
   */
  deckCount(near: Vec2, radius: number): number;
}

/**
 * Height of the street itself. Where the 5 m ground lattice is too coarse, the
 * roadworks pass carries a street on a deck above the terrain
 * (`isRoadworksDeck`), and anything placed on bare terrain would sink into it.
 */
export function createStreetGround(terrain: TerrainSampler, decks?: StreetDecks): StreetGround {
  return {
    getHeightAt(x, z) {
      const ground = terrain.getHeightAt(x, z);
      if (ground === undefined || !decks) return ground;
      const deck = decks.deckSupport(x, z, ground + HIGHEST_STREET_M - 0.45, HIGHEST_STREET_M);
      return deck ? Math.max(ground, deck.height) : ground;
    },
    raycastGround: (origin, direction, distance) =>
      terrain.raycastGround(origin, direction, distance),
    deckCount: (near, radius) => decks?.deckCount(near, radius) ?? 0,
  };
}
