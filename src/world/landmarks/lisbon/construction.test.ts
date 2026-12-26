import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler, WorldChunk } from "../../../contracts";
import {
  buildConstructionSite,
  constructionPlan,
  isConstructionArea,
  siteCentre,
} from "./construction";
import { createKitMaterials } from "./kit";
import { prepareLandmarkChunk } from "./registry";
import { sculptSource } from "./sculpts";

const flat = (h: number): TerrainSampler => ({
  getHeightAt: () => h,
  raycastGround: () => undefined,
});
const square = (
  cx: number,
  cz: number,
  half: number,
  tags: Record<string, string>,
  id = "way/777",
): GeoArea => ({
  id,
  tags: { building: "construction", ...tags },
  footprint: {
    outer: [
      { x: cx - half, z: cz - half },
      { x: cx + half, z: cz - half },
      { x: cx + half, z: cz + half },
      { x: cx - half, z: cz + half },
    ],
    holes: [],
  },
});

const craneParts = () =>
  new Map(
    ["guindaste", "guindaste-far"].map((name) => {
      return [name, new THREE.BoxGeometry(1, 1, 1)] as const;
    }),
  );

describe("building sites", () => {
  it("drops subpixel fittings in the same draw without changing the fence colliders", () => {
    const site = buildConstructionSite(
      [square(0, 0, 20, { "building:levels": "6" })],
      flat(3),
      createKitMaterials(),
      sculptSource(craneParts()),
    )!;
    const geometry = (site.group.getObjectByName("construction:way/777:site") as THREE.Mesh)
      .geometry;
    const count = geometry.getAttribute("position").count;
    const fence = site.walls.getAttribute("position").count;
    const edge = geometry.boundingBox!.max.x;
    const at = (distance: number, scale = 1) => {
      site.update(0.1, { x: edge + distance, z: 0 }, scale);
      return geometry.drawRange.count;
    };
    const distant = at(130);
    expect(distant).toBeGreaterThan(0);
    expect(distant).toBeLessThan(count / 2);
    expect(at(115)).toBe(distant);
    expect(at(105)).toBe(count);
    expect(at(115)).toBe(count);
    expect(at(100, 0.68)).toBe(distant);
    expect(at(50, 0.68)).toBe(count);
    expect(site.walls.getAttribute("position").count).toBe(fence);
    expect(site.walls.drawRange.count).toBe(Infinity);
    site.dispose();
  });
  it("encloses a small curved site even when every mapped edge is shorter than a metre", () => {
    const outer = Array.from({ length: 20 }, (_, i) => ({
      x: 382.8 + 2 * Math.sin((Math.PI * i) / 10),
      z: -229.2 + 2.5 * Math.cos((Math.PI * i) / 10),
    }));
    const area = { ...square(0, 0, 1, {}), footprint: { outer, holes: [] } };
    const built = buildConstructionSite(
      [area],
      flat(5),
      createKitMaterials(),
      sculptSource(craneParts()),
    )!;
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(0);
    expect(built.group.getObjectByName("guindaste")).toBeUndefined();
    const bounds = new THREE.Box3().setFromObject(built.group);
    expect(bounds.max.y).toBeLessThan(8);
    expect(bounds.min.y).toBeLessThan(5);
    built.dispose();
  });

  it("strips construction footprints from streamed chunks and keeps other buildings", () => {
    const chunk = {
      id: "0,0",
      lod: 0,
      roads: [],
      buildings: [
        square(50, -50, 10, { construction: "apartments", "building:levels": "4" }),
        square(90, -50, 10, { building: "house" }, "way/2"),
      ],
    } as unknown as WorldChunk;
    const filtered = prepareLandmarkChunk(chunk);
    expect(filtered.buildings.map(({ id }) => id)).toEqual(["way/2"]);
    expect(isConstructionArea(square(0, 0, 5, {}))).toBe(true);
  });

  it("reads planned storeys from levels, height and the construction type", () => {
    expect(constructionPlan(square(0, 0, 5, { "building:levels": "5" })).storeys).toBe(5);
    expect(constructionPlan(square(0, 0, 5, { height: "12" })).storeys).toBe(4);
    expect(constructionPlan(square(0, 0, 5, { construction: "apartments" })).storeys).toBe(4);
    expect(constructionPlan(square(0, 0, 5, { construction: "school" })).storeys).toBe(3);
    expect(constructionPlan(square(0, 0, 5, { construction: "industrial" })).storeys).toBe(1);
    expect(constructionPlan(square(0, 0, 5, { "building:levels": "30" })).storeys).toBe(9);
  });

  it("builds hoardings, unfinished slabs, scaffold and crane on a mapped site", () => {
    const materials = createKitMaterials();
    const sculpts = sculptSource(craneParts());
    const area = square(120, -80, 11, {
      construction: "apartments",
      "building:levels": "5",
      name: "Obra da Avenida",
    });
    const built = buildConstructionSite([area], flat(12), materials, sculpts)!;
    expect(built.group.name).toBe("construction:way/777");
    const site = built.group.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh;
    site.geometry.computeBoundingBox();
    const box = site.geometry.boundingBox!;
    expect(box.max.y).toBeGreaterThan(12 + 5 * 3.05);
    expect(box.min.y).toBeLessThan(12);
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(200);
    const crane = built.group.children.find(
      (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === "guindaste",
    ) as THREE.LOD | undefined;
    expect(crane).toBeDefined();
    expect(crane!.position.y).toBeCloseTo(12, 2);
    expect(crane!.scale.x).toBeGreaterThan(0.7);
    expect(crane!.scale.x).toBeLessThan(1.45);
    built.dispose();
  });

  it("leaves a small one-storey site without a crane and falls back when no sculpt is loaded", () => {
    const materials = createKitMaterials();
    const area = square(-40, 60, 6, { construction: "industrial", "building:levels": "1" });
    const built = buildConstructionSite([area], flat(5), materials)!;
    expect(built.group.children).toHaveLength(1);
    const mesh = built.group.children[0] as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(5 + 3.05);
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(100);
    built.dispose();
    expect(siteCentre([area])).toEqual({ x: -40, z: 60 });
  });
});
