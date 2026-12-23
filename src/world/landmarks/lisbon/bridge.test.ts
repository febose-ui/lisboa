import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { geoToLocal } from "../../geo";
import {
  BRIDGE_SOUTH_LIMIT_Z,
  BRIDGE_STATIONS,
  TOWER_TOP_Y,
  bridgeAlignment,
  buildBridge,
  cableHeight,
  isBridgeEdge,
} from "./bridge";
import { createKitMaterials } from "./kit";
import { sculptSource } from "./sculpts";

describe("Ponte 25 de Abril", () => {
  const alignment = bridgeAlignment();

  it("puts both towers on the mapped OSM tower vertices", () => {
    for (const [station, key] of [
      [alignment.northTower, "northTower"],
      [alignment.southTower, "southTower"],
    ] as const) {
      const [lat, lon] = BRIDGE_STATIONS[key];
      const mapped = geoToLocal(lat, lon);
      const p = alignment.frame(station).position;
      expect(Math.hypot(p.x - mapped.x, p.z - mapped.z)).toBeLessThan(3);
    }
    // The real main span is 1,013 m between tower axes.
    expect(alignment.southTower - alignment.northTower).toBeGreaterThan(1000);
    expect(alignment.southTower - alignment.northTower).toBeLessThan(1030);
  });

  it("starts at the Alcântara ground road and stops inside the streamed world", () => {
    const start = alignment.points[0]!;
    const osmStart = geoToLocal(38.7083689, -9.1779497);
    expect(Math.hypot(start.x - osmStart.x, start.z - osmStart.z)).toBeLessThan(10);
    expect(start.y).toBeCloseTo(46.4, 1);
    expect(alignment.points.at(-1)!.z).toBeLessThanOrEqual(BRIDGE_SOUTH_LIMIT_Z);
    expect(alignment.length).toBeGreaterThan(3000);
  });

  it("clears the Tagus by about 70 m and keeps grades drivable", () => {
    const mid = alignment.heightAt((alignment.northTower + alignment.southTower) / 2);
    expect(mid).toBeGreaterThan(66);
    for (let i = 1; i < alignment.points.length; i++) {
      const a = alignment.points[i - 1]!;
      const b = alignment.points[i]!;
      const run = Math.hypot(b.x - a.x, b.z - a.z);
      expect(Math.abs(b.y - a.y) / run).toBeLessThan(0.07);
    }
  });

  it("hangs the cables from the tower tops and keeps them above the deck", () => {
    expect(cableHeight(alignment, alignment.northTower)).toBeCloseTo(TOWER_TOP_Y, 0);
    expect(cableHeight(alignment, alignment.southTower)).toBeCloseTo(TOWER_TOP_Y, 0);
    for (let s = alignment.northAnchorage; s <= alignment.southAnchorage; s += 25) {
      expect(cableHeight(alignment, s)).toBeGreaterThan(alignment.heightAt(s) + 1);
    }
  });

  it("builds an upward-facing deck collider over the whole length", () => {
    const bridge = buildBridge(createKitMaterials(), { detail: "reduced" });
    const normal = bridge.deck.getAttribute("normal");
    for (let i = 0; i < normal.count; i++) expect(normal.getY(i)).toBeGreaterThan(0.95);
    const box = new THREE.Box3().setFromBufferAttribute(
      bridge.deck.getAttribute("position") as THREE.BufferAttribute,
    );
    expect(box.max.z - box.min.z).toBeGreaterThan(3000);
    expect(bridge.walls.getAttribute("position").count).toBeGreaterThan(1000);
    bridge.dispose();
  });

  it("recognises the mapped edges it replaces", () => {
    expect(isBridgeEdge("way/10073105#22.0")).toBe(true);
    expect(isBridgeEdge("ramp:way/22286596:21@4")).toBe(true);
    expect(isBridgeEdge("way/100731050#1.0")).toBe(false);
  });

  it("dresses the bridge with sculpted towers, truss panels, anchorages and piers", () => {
    const materials = createKitMaterials();
    const names = [
      "ponte-tower",
      "ponte-truss-a",
      "ponte-truss-b",
      "ponte-anchorage",
      "ponte-pier",
    ];
    const parts = Object.fromEntries(
      names.flatMap((name) =>
        [name, `${name}-far`].map((part) => {
          const group = new THREE.Group();
          group.add(
            new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()),
          );
          return [part, group];
        }),
      ),
    );
    const built = buildBridge(materials, {
      detail: "reduced",
      sculpts: sculptSource(parts, materials),
    });
    const named = (name: string) =>
      built.group.children.filter(
        (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === name,
      );
    expect(named("ponte-tower")).toHaveLength(2);
    expect(named("ponte-anchorage")).toHaveLength(2);
    expect(named("ponte-pier").length).toBeGreaterThan(5);
    const panels = [...named("ponte-truss-a"), ...named("ponte-truss-b")].reduce(
      (total, row) => total + ((row as THREE.LOD).levels[0]!.object as THREE.InstancedMesh).count,
      0,
    );
    expect(panels).toBeGreaterThan(80);
    const tower = named("ponte-tower")[0] as THREE.LOD;
    const mapped = alignment.frame(alignment.northTower).position;
    const distances = (named("ponte-tower") as THREE.LOD[]).map((lod) =>
      Math.hypot(lod.position.x - mapped.x, lod.position.z - mapped.z),
    );
    expect(Math.min(...distances)).toBeLessThan(1);
    expect(tower.position.y).toBeCloseTo(mapped.y, 1);
    for (const anchorage of named("ponte-anchorage") as THREE.LOD[]) {
      const mapped = alignment.frame(alignment.northAnchorage).position;
      const south = alignment.frame(alignment.southAnchorage).position;
      const expected =
        Math.hypot(anchorage.position.x - mapped.x, anchorage.position.z - mapped.z) <
        Math.hypot(anchorage.position.x - south.x, anchorage.position.z - south.z)
          ? mapped
          : south;
      expect(anchorage.position.y).toBeCloseTo(expected.y - 7.2, 2);
    }
    built.dispose();

    const plain = buildBridge(createKitMaterials(), { detail: "reduced" });
    expect(
      plain.group.children.some(
        (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === "ponte-tower",
      ),
    ).toBe(false);
    plain.dispose();
  });
});
