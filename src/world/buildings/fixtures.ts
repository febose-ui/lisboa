import {
  chunkIdAt,
  type BoundsXZ,
  type ChunkId,
  type GeoArea,
  type GroundHit,
  type HeightGrid,
  type TerrainSampler,
  type Vec3,
  type WorldChunk,
} from "../../contracts";

export type BuildingsFixtureName = "grey-district" | "seam-block" | "dense-blocks" | "roof-study";

export interface BuildingsFixture {
  readonly name: BuildingsFixtureName;
  readonly label: string;
  readonly description: string;
  readonly chunks: readonly WorldChunk[];
  readonly sampler: TerrainSampler;
  readonly minHeight: number;
  readonly maxHeight: number;
}

function rampHeightGrid(
  bounds: BoundsXZ,
  columns: number,
  rows: number,
  heightAt: (x: number, z: number) => number,
): HeightGrid {
  const samples: number[] = [];
  for (let row = 0; row < rows; row++) {
    const z = bounds.minZ + (row * (bounds.maxZ - bounds.minZ)) / (rows - 1);
    for (let column = 0; column < columns; column++) {
      const x = bounds.minX + (column * (bounds.maxX - bounds.minX)) / (columns - 1);
      samples.push(heightAt(x, z));
    }
  }
  return { bounds, columns, rows, samples };
}

function bilinearHeight(grid: HeightGrid, x: number, z: number): number | undefined {
  const columns = grid.columns;
  const rows = grid.rows;
  if (columns < 2 || rows < 2) return undefined;
  const width = grid.bounds.maxX - grid.bounds.minX;
  const depth = grid.bounds.maxZ - grid.bounds.minZ;
  if (width <= 0 || depth <= 0) return undefined;
  const u = ((x - grid.bounds.minX) / width) * (columns - 1);
  const v = ((z - grid.bounds.minZ) / depth) * (rows - 1);
  if (u < -1e-9 || v < -1e-9 || u > columns - 1 + 1e-9 || v > rows - 1 + 1e-9) return undefined;
  const column = Math.min(columns - 2, Math.max(0, Math.floor(u)));
  const row = Math.min(rows - 2, Math.max(0, Math.floor(v)));
  const tx = Math.min(1, Math.max(0, u - column));
  const tz = Math.min(1, Math.max(0, v - row));
  const at = (c: number, r: number) => grid.samples[r * columns + c];
  const samples = [
    at(column, row),
    at(column + 1, row),
    at(column, row + 1),
    at(column + 1, row + 1),
  ];
  const usable = samples.filter(
    (sample): sample is number => sample !== null && sample !== undefined,
  );
  if (usable.length === 0) return undefined;
  if (usable.length < 4) {
    return usable.reduce((sum, sample) => sum + sample, 0) / usable.length;
  }
  const top = (samples[0] as number) * (1 - tx) + (samples[1] as number) * tx;
  const bottom = (samples[2] as number) * (1 - tx) + (samples[3] as number) * tx;
  return top * (1 - tz) + bottom * tz;
}

/**
 * Minimal contract `TerrainSampler` for building fixtures and the demo. It does
 * not depend on W03 internals: heights come from the fixture's own height grids.
 */
export function createFixtureTerrainSampler(grids: readonly HeightGrid[]): TerrainSampler {
  const byId = new Map<ChunkId, HeightGrid>();
  for (const grid of grids) {
    const centreX = (grid.bounds.minX + grid.bounds.maxX) / 2;
    const centreZ = (grid.bounds.minZ + grid.bounds.maxZ) / 2;
    byId.set(chunkIdAt({ x: centreX, z: centreZ }), grid);
  }

  function gridAt(x: number, z: number): HeightGrid | undefined {
    const direct = byId.get(chunkIdAt({ x, z }));
    if (direct) return direct;
    return grids.find(
      (grid) =>
        x >= grid.bounds.minX &&
        x <= grid.bounds.maxX &&
        z >= grid.bounds.minZ &&
        z <= grid.bounds.maxZ,
    );
  }

  function getHeightAt(x: number, z: number): number | undefined {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return undefined;
    const grid = gridAt(x, z);
    return grid ? bilinearHeight(grid, x, z) : undefined;
  }

  return {
    getHeightAt,
    raycastGround(origin: Vec3, direction: Vec3, maxDistance: number): GroundHit | undefined {
      if (!Number.isFinite(maxDistance) || maxDistance < 0) return undefined;
      const length = Math.hypot(direction.x, direction.y, direction.z);
      if (!Number.isFinite(length) || length < 1e-9) return undefined;
      const dy = direction.y / length;
      const height = getHeightAt(origin.x, origin.z);
      if (height === undefined) return undefined;
      let distance: number;
      if (origin.y <= height) {
        distance = 0;
      } else {
        if (dy >= 0) return undefined;
        distance = (origin.y - height) / -dy;
        if (distance > maxDistance) return undefined;
      }
      const x = origin.x + (direction.x / length) * distance;
      const z = origin.z + (direction.z / length) * distance;
      return {
        position: { x, y: height, z },
        normal: { x: 0, y: 1, z: 0 },
        distance,
        chunkId: chunkIdAt({ x, z }),
      };
    },
  };
}

function rectangle(
  id: string,
  tags: Record<string, string>,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): GeoArea {
  return {
    id,
    tags,
    footprint: {
      outer: [
        { x: minX, z: minZ },
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
      ],
      holes: [],
    },
  };
}

function makeChunk(id: ChunkId, heightmap: HeightGrid, buildings: readonly GeoArea[]): WorldChunk {
  return {
    id,
    bounds: heightmap.bounds,
    lod: 0,
    terrain: { mesh: null, heightmap },
    roads: [],
    buildings,
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  };
}

function tileBounds(column: number, row: number): BoundsXZ {
  return {
    minX: column * 250,
    minZ: row * 250,
    maxX: (column + 1) * 250,
    maxZ: (row + 1) * 250,
  };
}

const greyDistrictHeight = (x: number, z: number) =>
  11 + Math.sin(x / 60) * 1.4 + Math.cos(z / 85) * 0.9 + z * 0.004;

/**
 * Original synthetic fixture, not OSM data. It exercises concave outlines,
 * courtyards, tag-derived heights, terraced rows, a seam-crossing pair and a
 * set of degenerate footprints the builder must reject.
 */
function greyDistrict(): BuildingsFixture {
  const grids = [0, 1].flatMap((row) =>
    [0, 1].map((column) => rampHeightGrid(tileBounds(column, row), 11, 11, greyDistrictHeight)),
  );
  const chunks = [
    makeChunk("0,0", grids[0] as HeightGrid, [
      rectangle(
        "pombaline:tall",
        { building: "yes", height: "22", "roof:height": "3" },
        30,
        150,
        75,
        205,
      ),
      rectangle("pombaline:row-1", { building: "yes", "building:levels": "3" }, 100, 160, 130, 205),
      rectangle("pombaline:row-2", { building: "yes", "building:levels": "4" }, 130, 160, 160, 205),
      {
        id: "pombaline:l-shape",
        tags: { building: "yes", "building:levels": "4", "addr:street": "Rua Aurea" },
        footprint: {
          outer: [
            { x: 40, z: 40 },
            { x: 120, z: 40 },
            { x: 120, z: 80 },
            { x: 80, z: 80 },
            { x: 80, z: 120 },
            { x: 40, z: 120 },
          ],
          holes: [],
        },
      },
      {
        id: "pombaline:courtyard",
        tags: { building: "yes", "building:levels": "5", "building:use": "residential" },
        footprint: {
          outer: [
            { x: 150, z: 30 },
            { x: 230, z: 30 },
            { x: 230, z: 110 },
            { x: 150, z: 110 },
          ],
          holes: [
            [
              { x: 170, z: 50 },
              { x: 210, z: 50 },
              { x: 210, z: 90 },
              { x: 170, z: 90 },
            ],
          ],
        },
      },
      rectangle("seam:west", { building: "yes", "building:levels": "4" }, 220, 150, 250, 220),
      rectangle("degenerate:short", { building: "yes" }, 10, 10, 20, 10),
      rectangle("degenerate:area", { building: "yes" }, 10, 220, 60, 220),
      {
        id: "degenerate:bowtie",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: 40, z: 220 },
            { x: 70, z: 240 },
            { x: 40, z: 240 },
            { x: 70, z: 220 },
          ],
          holes: [],
        },
      },
      {
        id: "degenerate:nan",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: Number.NaN, z: 230 },
            { x: 90, z: 230 },
            { x: 90, z: 240 },
          ],
          holes: [],
        },
      },
      {
        id: "degenerate:hole-outside",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: 150, z: 200 },
            { x: 200, z: 200 },
            { x: 200, z: 240 },
            { x: 150, z: 240 },
          ],
          holes: [
            [
              { x: 220, z: 210 },
              { x: 240, z: 210 },
              { x: 240, z: 230 },
              { x: 220, z: 230 },
            ],
          ],
        },
      },
    ]),
    makeChunk("1,0", grids[1] as HeightGrid, [
      rectangle("seam:east", { building: "yes", "building:levels": "4" }, 250, 150, 280, 220),
      rectangle("chiado:tower", { building: "yes", height: "18" }, 300, 170, 350, 230),
      {
        id: "alfama:notch",
        tags: { building: "yes", "building:levels": "3" },
        footprint: {
          outer: [
            { x: 320, z: 40 },
            { x: 400, z: 40 },
            { x: 400, z: 70 },
            { x: 360, z: 70 },
            { x: 360, z: 110 },
            { x: 320, z: 110 },
          ],
          holes: [],
        },
      },
      {
        id: "chiado:courtyard",
        tags: { building: "yes", "building:levels": "4" },
        footprint: {
          outer: [
            { x: 430, z: 40 },
            { x: 500, z: 40 },
            { x: 500, z: 120 },
            { x: 430, z: 120 },
          ],
          holes: [
            [
              { x: 450, z: 60 },
              { x: 480, z: 60 },
              { x: 480, z: 95 },
              { x: 450, z: 95 },
            ],
          ],
        },
      },
    ]),
    makeChunk("0,1", grids[2] as HeightGrid, [
      rectangle("warehouse", { building: "yes", height: "9" }, 40, 290, 140, 360),
      rectangle("pombaline:block", { building: "yes", "building:levels": "4" }, 160, 280, 240, 350),
      rectangle("shed", { building: "yes", "building:levels": "1" }, 30, 400, 90, 450),
    ]),
    makeChunk("1,1", grids[3] as HeightGrid, [
      rectangle("monsanto:low", { building: "yes", "building:levels": "2" }, 280, 300, 340, 360),
      {
        id: "courtyard:small",
        tags: { building: "yes", "building:levels": "3" },
        footprint: {
          outer: [
            { x: 380, z: 300 },
            { x: 460, z: 300 },
            { x: 460, z: 380 },
            { x: 380, z: 380 },
          ],
          holes: [
            [
              { x: 400, z: 320 },
              { x: 440, z: 320 },
              { x: 440, z: 360 },
              { x: 400, z: 360 },
            ],
          ],
        },
      },
      rectangle("seam:corner", { building: "yes", "building:levels": "3" }, 480, 380, 500, 420),
    ]),
  ];

  return {
    name: "grey-district",
    label: "Grey district fixture",
    description:
      "16 grey masses over four 250 m tiles: concave blocks, two courtyards, a terraced row and five deliberately malformed footprints.",
    chunks,
    sampler: createFixtureTerrainSampler(grids),
    minHeight: greyDistrictHeight(0, 500),
    maxHeight: greyDistrictHeight(500, 0),
  };
}

/**
 * Two buildings split across the x = 250 seam and two split across z = 250.
 * Flat ground keeps the seam comparison exact.
 */
function seamBlock(): BuildingsFixture {
  const heightAt = () => 12;
  const grids = [0, 1].flatMap((row) =>
    [0, 1].map((column) => rampHeightGrid(tileBounds(column, row), 5, 5, heightAt)),
  );
  const chunks = [
    makeChunk("0,0", grids[0] as HeightGrid, [
      rectangle("seam:x-west", { building: "yes", height: "15.5" }, 200, 80, 250, 160),
      rectangle("seam:z-north", { building: "yes", height: "15.5" }, 80, 200, 160, 250),
    ]),
    makeChunk("1,0", grids[1] as HeightGrid, [
      rectangle("seam:x-east", { building: "yes", height: "15.5" }, 250, 80, 300, 160),
    ]),
    makeChunk("0,1", grids[2] as HeightGrid, [
      rectangle("seam:z-south", { building: "yes", height: "15.5" }, 80, 250, 160, 300),
    ]),
    makeChunk("1,1", grids[3] as HeightGrid, []),
  ];

  return {
    name: "seam-block",
    label: "Shared seam fixture",
    description:
      "Four chunks, flat 12 m ground and two buildings split across tile seams with identical 15.5 m heights.",
    chunks,
    sampler: createFixtureTerrainSampler(grids),
    minHeight: 12,
    maxHeight: 12,
  };
}

/**
 * 192 deterministic masses over four tiles for build-time and triangle-budget
 * measurements. Every third block is concave and every seventh has a courtyard.
 */
function denseBlocks(): BuildingsFixture {
  const heightAt = (x: number, z: number) => 14 + Math.sin(x / 42) * 1.1 + z * 0.003;
  const grids = [0, 1].flatMap((row) =>
    [0, 1].map((column) => rampHeightGrid(tileBounds(column, row), 9, 9, heightAt)),
  );
  const chunks: WorldChunk[] = [];
  const heights: number[] = [];
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < 2; column++) {
      const index = row * 2 + column;
      const bounds = tileBounds(column, row);
      const buildings: GeoArea[] = [];
      for (let blockRow = 0; blockRow < 6; blockRow++) {
        for (let blockColumn = 0; blockColumn < 8; blockColumn++) {
          const id = `dense:${column},${row}:${blockRow}:${blockColumn}`;
          const minX = bounds.minX + 8 + blockColumn * 30;
          const minZ = bounds.minZ + 8 + blockRow * 40;
          const maxX = minX + 22;
          const maxZ = minZ + 30;
          const levels = String(2 + ((blockRow * 3 + blockColumn * 5 + index) % 4));
          const tags: Record<string, string> = {
            building: "yes",
            "building:levels": levels,
          };
          if ((blockRow + blockColumn + index) % 11 === 0) tags["height"] = "18";
          const style = (blockRow * 8 + blockColumn + index) % 7;
          if (style === 0) {
            buildings.push({
              id,
              tags,
              footprint: {
                outer: [
                  { x: minX, z: minZ },
                  { x: maxX, z: minZ },
                  { x: maxX, z: minZ + 12 },
                  { x: minX + 14, z: minZ + 12 },
                  { x: minX + 14, z: maxZ },
                  { x: minX, z: maxZ },
                ],
                holes: [],
              },
            });
          } else if (style === 3) {
            buildings.push({
              id,
              tags,
              footprint: {
                outer: [
                  { x: minX, z: minZ },
                  { x: maxX, z: minZ },
                  { x: maxX, z: maxZ },
                  { x: minX, z: maxZ },
                ],
                holes: [
                  [
                    { x: minX + 6, z: minZ + 8 },
                    { x: maxX - 6, z: minZ + 8 },
                    { x: maxX - 6, z: maxZ - 8 },
                    { x: minX + 6, z: maxZ - 8 },
                  ],
                ],
              },
            });
          } else {
            buildings.push(rectangle(id, tags, minX, minZ, maxX, maxZ));
          }
        }
      }
      chunks.push(
        makeChunk(
          chunkIdAt({ x: bounds.minX + 1, z: bounds.minZ + 1 }),
          grids[index] as HeightGrid,
          buildings,
        ),
      );
      heights.push(heightAt(bounds.minX, bounds.minZ), heightAt(bounds.maxX, bounds.maxZ));
    }
  }

  return {
    name: "dense-blocks",
    label: "Dense blocks fixture",
    description:
      "192 deterministic masses over four 250 m tiles: rectangular terraces, concave notches and courtyards for build-time and triangle budgets.",
    chunks,
    sampler: createFixtureTerrainSampler(grids),
    minHeight: Math.min(...heights),
    maxHeight: Math.max(...heights),
  };
}

/**
 * Original roof-shape study: one 250 m tile with a gabled long house, a rotated
 * gable, a hipped square, a pyramidal pentagon, a skillion, the two default
 * heuristics and three deliberate flat fallbacks (mansard, courtyard, seam).
 */
function roofStudy(): BuildingsFixture {
  const bounds = tileBounds(0, 0);
  const ground = 15;
  const grid = rampHeightGrid(bounds, 5, 5, () => ground);

  const rotated = ((): GeoArea => {
    const centre = { x: 50, z: 55 };
    const angle = (25 * Math.PI) / 180;
    const along = { x: Math.cos(angle) * 22, z: Math.sin(angle) * 22 };
    const across = { x: -Math.sin(angle) * 8, z: Math.cos(angle) * 8 };
    const corner = (alongSign: number, acrossSign: number) => ({
      x: centre.x + along.x * alongSign + across.x * acrossSign,
      z: centre.z + along.z * alongSign + across.z * acrossSign,
    });
    return {
      id: "roof:gabled-rotated",
      tags: {
        building: "yes",
        height: "16",
        "roof:shape": "gabled",
        "roof:direction": "0",
      },
      footprint: {
        outer: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
        holes: [],
      },
    };
  })();

  const chunk = makeChunk("0,0", grid, [
    rectangle(
      "roof:gabled-long",
      { building: "yes", height: "18", "roof:shape": "gabled", "roof:height": "2.6" },
      110,
      20,
      160,
      40,
    ),
    rotated,
    rectangle(
      "roof:hipped-square",
      { building: "yes", height: "15", "roof:shape": "hipped" },
      175,
      20,
      205,
      50,
    ),
    {
      id: "roof:pyramidal",
      tags: { building: "yes", height: "14", "roof:shape": "pyramidal" },
      footprint: {
        outer: [
          { x: 40, z: 105 },
          { x: 80, z: 100 },
          { x: 92, z: 126 },
          { x: 62, z: 145 },
          { x: 34, z: 130 },
        ],
        holes: [],
      },
    },
    rectangle(
      "roof:skillion",
      {
        building: "yes",
        height: "12",
        "roof:shape": "skillion",
        "roof:direction": "E",
      },
      100,
      70,
      130,
      92,
    ),
    rectangle(
      "roof:mansard-fallback",
      { building: "yes", height: "17", "roof:shape": "mansard" },
      160,
      80,
      200,
      110,
    ),
    {
      id: "roof:courtyard-fallback",
      tags: { building: "yes", height: "16", "roof:shape": "hipped" },
      footprint: {
        outer: [
          { x: 30, z: 150 },
          { x: 90, z: 150 },
          { x: 90, z: 210 },
          { x: 30, z: 210 },
        ],
        holes: [
          [
            { x: 50, z: 168 },
            { x: 74, z: 168 },
            { x: 74, z: 194 },
            { x: 50, z: 194 },
          ],
        ],
      },
    },
    {
      id: "roof:concave-fallback",
      tags: { building: "yes", height: "15", "roof:shape": "gabled" },
      footprint: {
        outer: [
          { x: 130, z: 150 },
          { x: 190, z: 150 },
          { x: 190, z: 178 },
          { x: 162, z: 178 },
          { x: 162, z: 210 },
          { x: 130, z: 210 },
        ],
        holes: [],
      },
    },
    rectangle(
      "roof:seam-fallback",
      { building: "yes", height: "16", "roof:shape": "gabled" },
      210,
      150,
      250,
      200,
    ),
    rectangle("roof:default-long", { building: "yes", "building:levels": "3" }, 20, 20, 40, 70),
    rectangle(
      "roof:default-square",
      { building: "yes", "building:levels": "3" },
      150,
      120,
      180,
      150,
    ),
  ]);

  return {
    name: "roof-study",
    label: "Roof shape study",
    description:
      "Eleven masses on flat ground: gabled, rotated gabled, hipped, pyramidal, skillion, two default heuristics and flat fallbacks for mansard, courtyard, concave and seam footprints.",
    chunks: [chunk],
    sampler: createFixtureTerrainSampler([grid]),
    minHeight: ground,
    maxHeight: ground,
  };
}

export function loadBuildingsFixture(
  name: BuildingsFixtureName = "grey-district",
): BuildingsFixture {
  if (name === "seam-block") return seamBlock();
  if (name === "dense-blocks") return denseBlocks();
  if (name === "roof-study") return roofStudy();
  return greyDistrict();
}
