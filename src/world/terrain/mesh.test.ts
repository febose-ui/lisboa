import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { chunkBounds } from "../../contracts";
import type { WorldChunk } from "../../contracts";
import {
  buildTerrainGeometry,
  buildTerrainGroup,
  buildTerrainMesh,
  disposeTerrainGroup,
  lodSampleIndices,
} from "./mesh";
import { createTerrainSplatMaterial } from "./material";
import { flatGrid, makeArea, makeChunk, makeRoad, rampGrid } from "./test-helpers";

function positionsOf(geometry: THREE.BufferGeometry): Float32Array {
  return geometry.getAttribute("position").array as Float32Array;
}

function normalsOf(geometry: THREE.BufferGeometry): Float32Array {
  return geometry.getAttribute("normal").array as Float32Array;
}

function splatOf(geometry: THREE.BufferGeometry): Float32Array {
  return geometry.getAttribute("aSplat").array as Float32Array;
}

function edgeVertices(
  chunk: WorldChunk,
  lod: 0 | 1 | 2,
  edge: "west" | "east",
  neighbours?: {
    west?: WorldChunk["terrain"]["heightmap"];
    east?: WorldChunk["terrain"]["heightmap"];
  },
): { x: number; y: number; z: number; nx: number; ny: number; nz: number }[] {
  const { geometry } = buildTerrainGeometry(chunk, { lod, splat: false, neighbours });
  const positions = positionsOf(geometry);
  const normals = normalsOf(geometry);
  const targetX = edge === "west" ? chunk.bounds.minX : chunk.bounds.maxX;
  const result: { x: number; y: number; z: number; nx: number; ny: number; nz: number }[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    if (Math.abs((positions[i * 3] as number) - targetX) > 1e-6) continue;
    result.push({
      x: positions[i * 3] as number,
      y: positions[i * 3 + 1] as number,
      z: positions[i * 3 + 2] as number,
      nx: normals[i * 3] as number,
      ny: normals[i * 3 + 1] as number,
      nz: normals[i * 3 + 2] as number,
    });
  }
  geometry.dispose();
  return result.sort((a, b) => a.z - b.z);
}

function seamChunks(): { west: WorldChunk; east: WorldChunk } {
  const westBounds = chunkBounds(0, 0);
  const eastBounds = chunkBounds(1, 0);
  const heightAt = (x: number, z: number) => 20 + x * 0.04 + z * 0.02;
  const west = makeChunk("0,0", rampGrid(westBounds, 5, 5, heightAt));
  const east = makeChunk("1,0", rampGrid(eastBounds, 5, 5, heightAt));
  return { west, east };
}

describe("terrain geometry", () => {
  it("reduces vertices and triangles by LOD while keeping the tile edge", () => {
    const chunk = makeChunk(
      "0,0",
      rampGrid(chunkBounds(0, 0), 5, 5, (x, z) => z - x),
    );
    const lod0 = buildTerrainGeometry(chunk, { lod: 0, splat: false });
    const lod1 = buildTerrainGeometry(chunk, { lod: 1, splat: false });
    const lod2 = buildTerrainGeometry(chunk, { lod: 2, splat: false });

    expect(lod0.vertices).toBe(25);
    expect(lod0.triangles).toBe(32);
    expect(lod1.vertices).toBe(9);
    expect(lod1.triangles).toBe(8);
    expect(lod2.vertices).toBe(4);
    expect(lod2.triangles).toBe(2);

    for (const result of [lod0, lod1, lod2]) {
      const positions = positionsOf(result.geometry);
      for (let i = 0; i < positions.length; i++) expect(Number.isFinite(positions[i])).toBe(true);
      const box = result.geometry.boundingBox;
      expect(box?.min.x).toBeCloseTo(0, 6);
      expect(box?.max.x).toBeCloseTo(250, 6);
    }
    expect(chunk.lod).toBe(0);
    expect(buildTerrainGeometry(chunk, { splat: false }).lod).toBe(0);
  });

  it("produces a subset of edge samples at coarser LODs", () => {
    expect(lodSampleIndices(26, 2)).toEqual([0, 4, 8, 12, 16, 20, 24, 25]);
    expect(lodSampleIndices(51, 2)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 50]);
    const fine = lodSampleIndices(26, 0);
    for (const index of lodSampleIndices(26, 1)) expect(fine).toContain(index);
    for (const index of lodSampleIndices(26, 2)) expect(lodSampleIndices(26, 1)).toContain(index);
    expect(lodSampleIndices(1, 2)).toEqual([0]);
  });

  it("winds every base triangle upward", () => {
    const chunk = makeChunk(
      "0,0",
      rampGrid(chunkBounds(0, 0), 4, 4, (x, z) => x * 0.1 + z * 0.3),
    );
    const { geometry } = buildTerrainGeometry(chunk, { lod: 0, splat: false });
    const positions = positionsOf(geometry);
    const index = geometry.getIndex();
    expect(index).not.toBeNull();
    const indices = index?.array as ArrayLike<number>;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] as number;
      const b = indices[i + 1] as number;
      const c = indices[i + 2] as number;
      const ab = new THREE.Vector3(
        (positions[b * 3] as number) - (positions[a * 3] as number),
        (positions[b * 3 + 1] as number) - (positions[a * 3 + 1] as number),
        (positions[b * 3 + 2] as number) - (positions[a * 3 + 2] as number),
      );
      const ac = new THREE.Vector3(
        (positions[c * 3] as number) - (positions[a * 3] as number),
        (positions[c * 3 + 1] as number) - (positions[a * 3 + 1] as number),
        (positions[c * 3 + 2] as number) - (positions[a * 3 + 2] as number),
      );
      expect(ab.cross(ac).y).toBeGreaterThan(0);
    }
  });

  it("matches seam heights and normals across adjacent tiles at every LOD", () => {
    const { west, east } = seamChunks();
    for (const lod of [0, 1, 2] as const) {
      const westEdge = edgeVertices(west, lod, "east");
      const eastEdge = edgeVertices(east, lod, "west");
      expect(westEdge.length).toBe(eastEdge.length);
      for (let i = 0; i < westEdge.length; i++) {
        const a = westEdge[i]!;
        const b = eastEdge[i]!;
        expect(a.z).toBeCloseTo(b.z, 9);
        expect(a.y).toBeCloseTo(b.y, 9);
        expect(a.nx).toBeCloseTo(b.nx, 9);
        expect(a.ny).toBeCloseTo(b.ny, 9);
        expect(a.nz).toBeCloseTo(b.nz, 9);
      }
    }

    // A coarse edge is a coincident subset of the fine edge.
    const fine = edgeVertices(west, 0, "east");
    const coarse = edgeVertices(west, 2, "east");
    for (const vertex of coarse) {
      const match = fine.find((candidate) => Math.abs(candidate.z - vertex.z) < 1e-9);
      expect(match).toBeDefined();
      expect(match?.y).toBeCloseTo(vertex.y, 9);
    }
  });

  it("uses neighbouring height grids for continuous boundary normals", () => {
    const surface = (x: number, z: number) => 20 + Math.sin(x / 25) * 10 + Math.cos(z / 40) * 4;
    const west = makeChunk("0,0", rampGrid(chunkBounds(0, 0), 5, 5, surface));
    const east = makeChunk("1,0", rampGrid(chunkBounds(1, 0), 5, 5, surface));

    const plainWest = edgeVertices(west, 0, "east");
    const plainEast = edgeVertices(east, 0, "west");
    expect(Math.abs((plainWest[0]?.nx ?? 0) - (plainEast[0]?.nx ?? 0))).toBeGreaterThan(0.01);

    const seamlessWest = edgeVertices(west, 0, "east", { east: east.terrain.heightmap });
    const seamlessEast = edgeVertices(east, 0, "west", { west: west.terrain.heightmap });
    for (let i = 0; i < seamlessWest.length; i++) {
      expect(seamlessWest[i]?.nx).toBeCloseTo(seamlessEast[i]?.nx ?? 0, 9);
      expect(seamlessWest[i]?.ny).toBeCloseTo(seamlessEast[i]?.ny ?? 0, 9);
      expect(seamlessWest[i]?.nz).toBeCloseTo(seamlessEast[i]?.nz ?? 0, 9);
    }
  });

  it("wires neighbouring height grids automatically in a terrain group", () => {
    const surface = (x: number, z: number) => 20 + Math.sin(x / 25) * 10 + Math.cos(z / 40) * 4;
    const west = makeChunk("0,0", rampGrid(chunkBounds(0, 0), 5, 5, surface));
    const east = makeChunk("1,0", rampGrid(chunkBounds(1, 0), 5, 5, surface));
    const group = buildTerrainGroup([west, east], new THREE.MeshBasicMaterial(), {
      lod: 0,
      splat: false,
    });
    const meshes = group.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh,
    );
    expect(meshes).toHaveLength(2);

    const edge = (mesh: THREE.Mesh): { z: number; nx: number; ny: number; nz: number }[] => {
      const positions = positionsOf(mesh.geometry);
      const normals = normalsOf(mesh.geometry);
      const result: { z: number; nx: number; ny: number; nz: number }[] = [];
      for (let i = 0; i < positions.length / 3; i++) {
        if (Math.abs((positions[i * 3] as number) - 250) > 1e-6) continue;
        result.push({
          z: positions[i * 3 + 2] as number,
          nx: normals[i * 3] as number,
          ny: normals[i * 3 + 1] as number,
          nz: normals[i * 3 + 2] as number,
        });
      }
      return result.sort((a, b) => a.z - b.z);
    };

    const westEdge = edge(meshes[0] as THREE.Mesh);
    const eastEdge = edge(meshes[1] as THREE.Mesh);
    expect(westEdge.length).toBe(eastEdge.length);
    for (let i = 0; i < westEdge.length; i++) {
      expect(westEdge[i]?.nx).toBeCloseTo(eastEdge[i]?.nx ?? 0, 9);
      expect(westEdge[i]?.ny).toBeCloseTo(eastEdge[i]?.ny ?? 0, 9);
      expect(westEdge[i]?.nz).toBeCloseTo(eastEdge[i]?.nz ?? 0, 9);
    }
    disposeTerrainGroup(group);
  });

  it("adds an outward skirt without changing the base surface", () => {
    const chunk = makeChunk("0,0", flatGrid(chunkBounds(0, 0), 3, 3, 10));
    const { geometry } = buildTerrainGeometry(chunk, { lod: 0, skirt: 3, splat: false });
    expect(geometry.getAttribute("position").count).toBe(9 + 4 * 3);
    expect((geometry.index?.count ?? 0) / 3).toBe(8 + 4 * 2 * 2);
    expect(geometry.boundingBox?.min.y).toBeCloseTo(7, 6);
    const normals = normalsOf(geometry);
    for (let i = 9; i < 21; i++) {
      expect(Math.abs(normals[i * 3 + 1] as number)).toBeLessThan(1e-6);
      expect(
        Math.abs(normals[i * 3] as number) + Math.abs(normals[i * 3 + 2] as number),
      ).toBeCloseTo(1, 6);
    }
  });

  it("builds a splat attribute dominated by asphalt on the carriageway", () => {
    const bounds = chunkBounds(0, 0);
    const chunk = makeChunk("0,0", flatGrid(bounds, 11, 11, 30), {
      roads: [
        makeRoad("main", [
          { x: 0, z: 125 },
          { x: 250, z: 125 },
        ]),
      ],
      landuse: [makeArea("forest", { natural: "wood" }, 0, 0, 250, 250)],
    });
    const { geometry } = buildTerrainGeometry(chunk, { lod: 0 });
    const positions = positionsOf(geometry);
    const splat = splatOf(geometry);
    let centre: number | undefined;
    let corner: number | undefined;
    for (let i = 0; i < positions.length / 3; i++) {
      const x = positions[i * 3] as number;
      const z = positions[i * 3 + 2] as number;
      if (Math.abs(x - 100) < 1e-6 && Math.abs(z - 125) < 1e-6) centre = i;
      if (Math.abs(x - 0) < 1e-6 && Math.abs(z - 0) < 1e-6) corner = i;
    }
    expect(centre).toBeDefined();
    expect(corner).toBeDefined();
    expect(splat[(centre as number) * 4] as number).toBeGreaterThan(0.85);
    expect(splat[(corner as number) * 4 + 3] as number).toBeGreaterThan(0.6);
    for (let i = 0; i < splat.length; i += 4) {
      const sum =
        (splat[i] as number) +
        (splat[i + 1] as number) +
        (splat[i + 2] as number) +
        (splat[i + 3] as number);
      expect(sum).toBeGreaterThanOrEqual(0);
      expect(sum).toBeLessThanOrEqual(1.000001);
    }
  });

  it("creates meshes and groups with world-space geometry and disposes them", () => {
    const bounds = chunkBounds(0, 0);
    const chunks = [
      makeChunk("0,0", flatGrid(bounds, 3, 3, 1)),
      makeChunk("1,0", flatGrid(chunkBounds(1, 0), 3, 3, 1)),
    ];
    const material = createTerrainSplatMaterial();
    const mesh = buildTerrainMesh(chunks[0] as WorldChunk, material);
    expect(mesh.position.x).toBe(0);
    expect(mesh.geometry.boundingBox?.min.x).toBe(0);
    expect(mesh.geometry.boundingBox?.max.x).toBe(250);
    expect(mesh.castShadow).toBe(true);

    const group = buildTerrainGroup(chunks, material);
    expect(group.children).toHaveLength(2);
    const dispose = vi.spyOn(THREE.BufferGeometry.prototype, "dispose");
    disposeTerrainGroup(group);
    expect(dispose).toHaveBeenCalledTimes(2);
    dispose.mockRestore();
    material.dispose();
  });
});
