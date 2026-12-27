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
    const end = alignment.points.at(-1)!;
    const a2 = geoToLocal(38.6794719, -9.17484075);
    expect(Math.hypot(end.x - a2.x, end.z - a2.z)).toBeLessThan(1.5);
    expect(end.y).toBeCloseTo(71.88);
    expect(bridgeAlignment(69.4, false).points.at(-1)!.z).toBeLessThan(3090);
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

  it.each(["full", "reduced"] as const)("runs both %s cables into the south sockets", (detail) => {
    const bridge = buildBridge(createKitMaterials(), { detail });
    const steel = bridge.group.getObjectByName("ponte:steel") as THREE.Mesh;
    const positions = steel.geometry.getAttribute("position");
    const colors = steel.geometry.getAttribute("color");
    const cable = new THREE.Color("#b33a2c");
    const { position, normal } = alignment.frame(alignment.southAnchorage);
    for (const side of [-13.8, 13.8]) {
      const socket = new THREE.Vector3(
        position.x + normal.x * side,
        cableHeight(alignment, alignment.southAnchorage),
        position.z + normal.z * side,
      );
      let gap = Infinity;
      for (let i = 0; i < positions.count; i++) {
        if (Math.abs(colors.getX(i) - cable.r) > 1e-5) continue;
        const vertex = new THREE.Vector3().fromBufferAttribute(positions, i);
        gap = Math.min(gap, vertex.distanceTo(socket));
      }
      expect(gap).toBeLessThan(0.8);
    }
    bridge.dispose();
  });

  it("recognises the mapped edges it replaces", () => {
    expect(isBridgeEdge("way/10073105#22.0")).toBe(true);
    expect(isBridgeEdge("ramp:way/22286596:21@4")).toBe(true);
    expect(isBridgeEdge("way/100731050#1.0")).toBe(false);
  });
});
