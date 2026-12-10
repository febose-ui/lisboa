import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  chunkBounds,
  type GeoArea,
  type GeoRoad,
  type NormalizedWorldData,
} from "../../src/contracts";
import {
  buildRoadGraph,
  buildWorld,
  decodeWorldChunk,
  encodeWorldChunk,
  parseChunkManifest,
  parseRoadGraphData,
  TileDecodeError,
} from "../../src/world/streaming";
import { main, parseCliArgs } from "./cli";
import {
  createBridgeApproachFixture,
  createMultiTileFixture,
  FIXTURE_HEIGHTMAP_SIZE,
} from "./fixture";

const fixture = createMultiTileFixture();
const buildStarted = performance.now();
const build = buildWorld(fixture);
const buildMilliseconds = performance.now() - buildStarted;
const tileByPath = new Map(build.tiles.map((tile) => [tile.path, tile]));
const chunkById = new Map(build.result.chunks.map((chunk) => [chunk.id, chunk]));

function polygonArea(area: GeoArea): number {
  const ring = area.footprint.outer;
  let sum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index]!;
    const next = ring[(index + 1) % ring.length]!;
    sum += current.x * next.z - next.x * current.z;
  }
  return Math.abs(sum) / 2;
}

describe("chunk builder", () => {
  it("builds one deterministic 250 m tile per visible chunk", () => {
    expect(build.result.manifest.chunks).toHaveLength(36);
    expect(build.tiles).toHaveLength(72);
    expect(build.result.chunks).toHaveLength(36);
    expect(build.result.manifest.tileSize).toBe(250);
    for (const entry of build.result.manifest.chunks) {
      const [column, row] = entry.id.split(",").map(Number) as [number, number];
      expect(entry.bounds).toEqual(chunkBounds(column, row));
      expect(entry.lods[0]).toMatchObject({ format: "binary" });
      expect(entry.lods[1]).toMatchObject({ format: "binary" });
      expect(entry.lods[2]).toBeNull();
      const lod0 = tileByPath.get(entry.lods[0]!.url);
      expect(lod0?.bytes.byteLength).toBeGreaterThan(0);
    }
    expect(encodeWorldChunk(build.result.chunks[0]!)).toEqual(
      tileByPath.get("chunks/0_0.l0.bin")!.bytes,
    );
    expect(buildMilliseconds).toBeLessThan(2000);
  });

  it("keeps height samples identical across every shared tile edge", () => {
    for (let row = 0; row < 6; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        const west = chunkById.get(`${column},${row}`)!;
        const east = chunkById.get(`${column + 1},${row}`)!;
        const westGrid = west.terrain.heightmap;
        const eastGrid = east.terrain.heightmap;
        expect(westGrid.columns).toBe(51);
        for (let gridRow = 0; gridRow < westGrid.rows; gridRow += 1) {
          const westSample = westGrid.samples[gridRow * westGrid.columns + westGrid.columns - 1];
          const eastSample = eastGrid.samples[gridRow * eastGrid.columns];
          expect(eastSample).toBe(westSample);
        }
      }
    }
    for (let column = 0; column < 6; column += 1) {
      for (let row = 0; row < 5; row += 1) {
        const north = chunkById.get(`${column},${row}`)!;
        const south = chunkById.get(`${column},${row + 1}`)!;
        for (let gridColumn = 0; gridColumn < north.terrain.heightmap.columns; gridColumn += 1) {
          const northSample =
            north.terrain.heightmap.samples[
              (north.terrain.heightmap.rows - 1) * north.terrain.heightmap.columns + gridColumn
            ];
          const southSample = south.terrain.heightmap.samples[gridColumn];
          expect(southSample).toBe(northSample);
        }
      }
    }
    const lodWest = tileByPath.get("chunks/0_0.l1.bin")!.chunk.terrain.heightmap;
    const lodEast = tileByPath.get("chunks/1_0.l1.bin")!.chunk.terrain.heightmap;
    expect(lodWest.columns).toBe(26);
    for (let row = 0; row < lodWest.rows; row += 1) {
      expect(lodEast.samples[row * lodEast.columns]).toBe(
        lodWest.samples[row * lodWest.columns + lodWest.columns - 1],
      );
    }
    // Mixed LOD0/LOD1 edges agree wherever their sample lattices coincide.
    const lod0 = chunkById.get("0,0")!.terrain.heightmap;
    for (let row = 0; row < lodWest.rows; row += 1) {
      expect(lod0.samples[row * 2 * lod0.columns + lod0.columns - 1]).toBe(
        lodWest.samples[row * lodWest.columns + lodWest.columns - 1],
      );
    }
  });

  it("keeps a junction that sits exactly on a four-tile seam", () => {
    const heightmap = {
      bounds: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 },
      columns: 3,
      rows: 3,
      samples: Array.from({ length: 9 }, () => 0),
    };
    const base = {
      class: "residential" as const,
      lanes: 2,
      oneway: "both" as const,
      speedKph: 30,
      layer: 0,
      bridge: false,
      tunnel: false,
    };
    const eastWest: GeoRoad = {
      ...base,
      id: "seam-test/ew",
      tags: {},
      nodeIds: ["wa", "j", "wb"],
      points: [
        { x: 100, z: 250 },
        { x: 250, z: 250 },
        { x: 400, z: 250 },
      ],
    };
    const northSouth: GeoRoad = {
      ...base,
      id: "seam-test/ns",
      tags: {},
      nodeIds: ["va", "j", "vb"],
      points: [
        { x: 250, z: 100 },
        { x: 250, z: 250 },
        { x: 250, z: 400 },
      ],
    };
    const data: NormalizedWorldData = {
      contractVersion: "0.1.0",
      bounds: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 },
      sources: fixture.sources,
      roads: [eastWest, northSouth],
      buildings: [],
      landuse: [],
      water: [],
      rail: [],
      pois: [],
      heightmap,
    };
    const graph = buildRoadGraph(data);
    const junction = graph.data.junctions.find((candidate) => candidate.id === "j:n:j@0");
    expect(junction).toMatchObject({ kind: "intersection" });
    const incident = graph.data.edges.filter(
      (edge) => edge.from === "n:j@0" || edge.to === "n:j@0",
    );
    expect(incident).toHaveLength(4);
    expect(new Set(incident.map((edge) => edge.id.split("#")[0]))).toEqual(
      new Set(["seam-test/ew", "seam-test/ns"]),
    );
    expect(graph.edgesByChunk.get("0,1")!.some((edge) => edge.id.startsWith("seam-test/ew"))).toBe(
      true,
    );
    expect(graph.edgesByChunk.get("1,1")!.some((edge) => edge.id.startsWith("seam-test/ns"))).toBe(
      true,
    );
  });

  it("shares seam nodes between adjacent tiles and keeps ways navigable", () => {
    expect(build.graph.seamNodeIds.length).toBeGreaterThan(0);
    const tilesByNode = new Map<string, Set<string>>();
    for (const chunk of build.result.chunks) {
      for (const road of chunk.roads) {
        for (const nodeId of [road.from, road.to]) {
          const tiles = tilesByNode.get(nodeId);
          if (tiles) tiles.add(chunk.id);
          else tilesByNode.set(nodeId, new Set([chunk.id]));
        }
      }
    }
    for (const seamNodeId of build.graph.seamNodeIds) {
      const tiles = tilesByNode.get(seamNodeId);
      expect(tiles, `seam ${seamNodeId}`).toBeDefined();
      expect(tiles!.size).toBeGreaterThanOrEqual(2);
      const node = build.graph.nodesById.get(seamNodeId)!;
      expect(Number.isFinite(node.position.y)).toBe(true);
    }

    const west = chunkById.get("0,0")!;
    const east = chunkById.get("1,0")!;
    const westRoad = west.roads.find(
      (road) => road.id.startsWith("fixture/ew") && road.points.at(-1)?.x === 250,
    )!;
    const eastRoad = east.roads.find(
      (road) => road.id.startsWith("fixture/ew") && road.points[0]?.x === 250,
    )!;
    expect(westRoad.points.at(-1)!.x).toBe(250);
    expect(eastRoad.points[0]!.x).toBe(250);
    expect(westRoad.to).toBe(eastRoad.from);
    expect(build.graph.nodesById.get(westRoad.to)).toBeDefined();
  });

  it("merges roads only at matching layers and marks junctions", () => {
    expect(build.graph.nodesById.has("n:fixture/layered@0")).toBe(true);
    expect(build.graph.nodesById.has("n:fixture/layered@1")).toBe(true);
    expect(build.graph.nodesById.has("n:fixture/junction@0")).toBe(true);
    for (const edge of build.result.roadGraph.edges) {
      expect(edge.from.endsWith("@0") === edge.to.endsWith("@0")).toBe(true);
    }
    const junction = build.result.roadGraph.junctions.find(
      (candidate) => candidate.id === "j:n:fixture/junction@0",
    );
    expect(junction?.kind).toBe("intersection");
    expect(
      build.result.roadGraph.junctions.some((candidate) => candidate.kind === "roundabout"),
    ).toBe(true);
  });

  it("clips polygons on seams and preserves holes", () => {
    const west = chunkById.get("0,1")!;
    const east = chunkById.get("1,1")!;
    const westBuilding = west.buildings.find((area) => area.id === "fixture/building/seam")!;
    const eastBuilding = east.buildings.find((area) => area.id === "fixture/building/seam")!;
    expect(westBuilding).toBeDefined();
    expect(eastBuilding).toBeDefined();
    for (const point of westBuilding.footprint.outer) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(250);
    }
    for (const point of eastBuilding.footprint.outer) {
      expect(point.x).toBeGreaterThanOrEqual(250);
      expect(point.x).toBeLessThanOrEqual(500);
    }
    expect(polygonArea(westBuilding) + polygonArea(eastBuilding)).toBeCloseTo(200 * 170, 3);

    const holedTiles = build.result.chunks.filter((chunk) =>
      chunk.buildings.some((area) => area.id === "fixture/building/hole"),
    );
    expect(holedTiles.length).toBeGreaterThan(1);
    expect(
      holedTiles.some(
        (chunk) =>
          chunk.buildings.find((area) => area.id === "fixture/building/hole")?.footprint.holes
            .length === 1,
      ),
    ).toBe(true);

    expect(chunkById.get("0,5")!.water).toHaveLength(1);
    expect(chunkById.get("5,5")!.water).toHaveLength(1);
  });

  it("round-trips every tile through the binary format", () => {
    for (const tile of build.tiles) {
      const decoded = decodeWorldChunk(tile.bytes);
      expect(decoded.id).toBe(tile.chunk.id);
      expect(decoded.lod).toBe(tile.chunk.lod);
      expect(decoded.bounds).toEqual(tile.chunk.bounds);
      expect(decoded.terrain.heightmap.columns).toBe(tile.chunk.terrain.heightmap.columns);
      expect(decoded.roads.map((road) => road.id)).toEqual(tile.chunk.roads.map((road) => road.id));
      expect(decoded.buildings.map((area) => area.id)).toEqual(
        tile.chunk.buildings.map((area) => area.id),
      );
    }
    const missing = decodeWorldChunk(tileByPath.get("chunks/3_3.l0.bin")!.bytes);
    expect(missing.terrain.heightmap.samples.some((sample) => sample === null)).toBe(true);
  });

  it("rejects corrupt tile payloads", () => {
    const bytes = new Uint8Array(tileByPath.get("chunks/0_0.l0.bin")!.bytes);
    bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0xff;
    expect(() => decodeWorldChunk(bytes)).toThrow(TileDecodeError);
    const badMagic = new Uint8Array(tileByPath.get("chunks/0_0.l0.bin")!.bytes);
    badMagic[0] = 0;
    expect(() => decodeWorldChunk(badMagic)).toThrow(TileDecodeError);
  });

  it("serializes the road graph for W04", () => {
    const parsed = parseRoadGraphData(build.roadGraphText);
    expect(parsed.nodes).toEqual(build.result.roadGraph.nodes);
    expect(parsed.edges).toEqual(build.result.roadGraph.edges);
    expect(parsed.junctions).toEqual(build.result.roadGraph.junctions);
  });

  it("documents the LOD sample counts", () => {
    expect(FIXTURE_HEIGHTMAP_SIZE).toBe(61);
    expect(chunkById.get("0,0")!.terrain.heightmap.columns).toBe(51);
    expect(tileByPath.get("chunks/0_0.l1.bin")!.chunk.terrain.heightmap.columns).toBe(26);
  });
});

describe("chunk CLI", () => {
  let temporary: string | undefined;

  afterAll(async () => {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  });

  it("parses explicit fixture and input modes", () => {
    expect(parseCliArgs([])).toMatchObject({ fixture: true, output: "dist/world" });
    expect(parseCliArgs(["--input", "world.json"])).toMatchObject({
      fixture: false,
      input: "world.json",
    });
    expect(parseCliArgs(["--input", "a.json", "--bridge-profile", "b.json"])).toMatchObject({
      bridgeProfile: "b.json",
    });
    expect(() => parseCliArgs(["--input", "a.json", "--fixture"])).toThrow();
    expect(() => parseCliArgs(["--bridge-profile"])).toThrow();
  });

  it("applies a bridge profile file to the serialized deck", async () => {
    temporary = await mkdtemp(join(tmpdir(), "lisboa-w02-bridge-"));
    const input = join(temporary, "bridge-fixture.json");
    await writeFile(input, JSON.stringify(createBridgeApproachFixture()));
    const profile = join(temporary, "bridges.json");
    await writeFile(
      profile,
      JSON.stringify([{ roadId: "bridge-test/deck", startY: 60, endY: 64 }]),
    );
    const output = join(temporary, "world");
    await main(["--input", input, "--bridge-profile", profile, "--output", output, "--json"], {
      cwd: temporary,
      log: () => undefined,
    });
    const graph = parseRoadGraphData(await readFile(join(output, "road-graph.json"), "utf8"));
    const deck = graph.edges.filter((edge) => edge.id.startsWith("bridge-test/deck#"));
    expect(deck.length).toBeGreaterThan(0);
    for (const edge of deck) {
      for (const point of edge.points) {
        expect(point.y).toBeCloseTo(60 + (4 * (point.x - 100)) / 300, 6);
      }
    }
    const ramps = graph.edges.filter((edge) => edge.id.startsWith("ramp:"));
    expect(ramps).toHaveLength(4);
  });

  it("writes a manifest whose relative URLs resolve to real tiles", async () => {
    temporary = await mkdtemp(join(tmpdir(), "lisboa-w02-"));
    const input = join(temporary, "fixture.json");
    await writeFile(input, JSON.stringify(fixture));
    const output = join(temporary, "world");
    const lines: string[] = [];
    const result = await main(["--input", input, "--output", output, "--json"], {
      cwd: temporary,
      log: (line) => lines.push(line),
    });
    expect(result.chunks).toBe(36);
    expect(result.tiles).toBe(72);
    expect(result.bytes).toBeGreaterThan(0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ chunks: 36, tiles: 72 });

    const manifestPath = join(output, "manifest.json");
    const manifest = parseChunkManifest(JSON.parse(await readFile(manifestPath, "utf8")));
    const base = pathToFileURL(manifestPath);
    let bytes = 0;
    for (const entry of manifest.chunks) {
      for (const asset of entry.lods) {
        if (!asset) continue;
        const file = await readFile(new URL(asset.url, base));
        bytes += file.byteLength;
        expect(file.byteLength).toBeGreaterThan(0);
      }
    }
    const graph = await readFile(new URL(manifest.roadGraphUrl, base), "utf8");
    expect(parseRoadGraphData(graph).edges.length).toBeGreaterThan(0);
    expect(bytes).toBeGreaterThan(0);
  });
});
