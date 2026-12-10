import {
  chunkBounds,
  chunkIdAt,
  type BoundsXZ,
  type GeoArea,
  type HeightGrid,
  type GroundHit,
  type TerrainSampler,
  type Vec2,
  type Vec3,
  type WorldChunk,
} from "../../contracts";
import { ARCO_DA_RUA_AUGUSTA, TORRE_DE_BELEM, surveyDefinition } from "./anchors";
import type { FootprintSurvey } from "./survey";

/**
 * Original synthetic fixtures for the W06 landmarks.
 *
 * Both sites are flat authored terraces at the published Praça/Belém local
 * coordinates. No live data is required to build, test or view them. The OSM
 * rings in `anchors.ts` still position each model on its real footprint.
 */
export type LandmarksFixtureName = "praca-do-comercio" | "belem";

export interface LandmarksFixture {
  readonly name: LandmarksFixtureName;
  readonly label: string;
  readonly description: string;
  readonly chunks: readonly WorldChunk[];
  readonly sampler: TerrainSampler;
  readonly arch: FootprintSurvey;
  readonly belem: FootprintSurvey;
  readonly surfaceY: number;
  /** Authored municipal square used by the arcades and furniture layout. */
  readonly plaza: {
    readonly centre: Vec2;
    readonly width: number;
    readonly depth: number;
    readonly surfaceY: number;
  };
  /** Flat planting bed for the instanced-tree fixture. */
  readonly grove: GeoArea;
}

const PRACA_SURFACE_Y = 4.2;
const BELEM_SURFACE_Y = 1.2;

/** Open square between the north wing and the river steps, from OSM ways. */
export const PRACA_PLAZA = {
  centre: { x: -24.15, z: -9.15 },
  width: 138.7,
  depth: 150.3,
} as const;

function flatGrid(bounds: BoundsXZ, height: number): HeightGrid {
  const columns = 5;
  const rows = 5;
  return {
    bounds,
    columns,
    rows,
    samples: new Array(columns * rows).fill(height) as number[],
  };
}

function flatSampler(height: number): TerrainSampler {
  return {
    getHeightAt: () => height,
    raycastGround(origin: Vec3, direction: Vec3, maxDistance: number): GroundHit | undefined {
      if (direction.y > -1e-6) return undefined;
      const distance = (height - origin.y) / direction.y;
      if (distance < 0 || distance > maxDistance) return undefined;
      const position = {
        x: origin.x + direction.x * distance,
        y: height,
        z: origin.z + direction.z * distance,
      };
      return {
        position,
        normal: { x: 0, y: 1, z: 0 },
        distance,
        chunkId: chunkIdAt(position),
      };
    },
  };
}

function plazaChunks(height: number): WorldChunk[] {
  const chunks: WorldChunk[] = [];
  for (const column of [-1, 0]) {
    for (const row of [-1, 0]) {
      const bounds = chunkBounds(column, row);
      chunks.push({
        id: `${column},${row}`,
        bounds,
        lod: 0,
        terrain: { mesh: null, heightmap: flatGrid(bounds, height) },
        roads: [],
        buildings: [],
        props: [],
        landuse: [],
        water: [],
        navData: { nodes: [], links: [] },
      });
    }
  }
  return chunks;
}

function groveArea(): GeoArea {
  return {
    id: "fixture/praca-grove",
    tags: { leisure: "garden", name: "Jardim da Praça (fixture)" },
    footprint: {
      outer: [
        { x: -78, z: 28 },
        { x: -30, z: 28 },
        { x: -30, z: 52 },
        { x: -74, z: 55 },
      ],
      holes: [],
    },
  };
}

export function loadLandmarksFixture(name: LandmarksFixtureName): LandmarksFixture {
  if (name === "belem") {
    const surfaceY = BELEM_SURFACE_Y;
    const sampler = flatSampler(surfaceY);
    return {
      name,
      label: "Belém riverside",
      description:
        "Flat authored terrace at the real Torre de Belém footprint; the Tagus lies beyond the bastion.",
      chunks: [
        {
          id: "-28,7",
          bounds: chunkBounds(-28, 7),
          lod: 0,
          terrain: { mesh: null, heightmap: flatGrid(chunkBounds(-28, 7), surfaceY) },
          roads: [],
          buildings: [],
          props: [],
          landuse: [],
          water: [],
          navData: { nodes: [], links: [] },
        },
      ],
      sampler,
      arch: surveyDefinition(ARCO_DA_RUA_AUGUSTA, { sampler, groundY: PRACA_SURFACE_Y }),
      belem: surveyDefinition(TORRE_DE_BELEM, { sampler, groundY: surfaceY }),
      surfaceY,
      plaza: {
        centre: PRACA_PLAZA.centre,
        width: PRACA_PLAZA.width,
        depth: PRACA_PLAZA.depth,
        surfaceY: PRACA_SURFACE_Y,
      },
      grove: groveArea(),
    };
  }
  const surfaceY = PRACA_SURFACE_Y;
  const sampler = flatSampler(surfaceY);
  return {
    name: "praca-do-comercio",
    label: "Praça do Comércio",
    description:
      "Authored Praça terrace: arcades, the Rua Augusta arch on its OSM footprint, Praça furniture and jacarandas.",
    chunks: plazaChunks(surfaceY),
    sampler,
    arch: surveyDefinition(ARCO_DA_RUA_AUGUSTA, { sampler, groundY: surfaceY }),
    belem: surveyDefinition(TORRE_DE_BELEM, { sampler, groundY: BELEM_SURFACE_Y }),
    surfaceY,
    plaza: {
      centre: PRACA_PLAZA.centre,
      width: PRACA_PLAZA.width,
      depth: PRACA_PLAZA.depth,
      surfaceY,
    },
    grove: groveArea(),
  };
}
