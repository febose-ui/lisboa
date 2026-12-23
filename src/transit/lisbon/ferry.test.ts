import { describe, expect, it } from "vitest";
import { Mesh } from "three";
import { WATER_LEVEL } from "../../world/env/water";
import { buildFerryGeometry, FERRY_HALF_LENGTH, FERRY_HALF_WIDTH } from "./ferry-model";
import { buildWake, positionWake } from "./ferry-wake";
import { createTransitMaterials } from "./models";

describe("Tagus ferry", () => {
  it("keeps the waterline and overall vessel dimensions when switching detail", () => {
    const [near, far] = [buildFerryGeometry(), buildFerryGeometry(true)];
    for (const { body, lights } of [near, far]) {
      const bounds = body.boundingBox!;
      expect(bounds.min.y).toBeLessThan(0);
      expect(bounds.max.y).toBeGreaterThan(8);
      expect(bounds.max.x).toBeCloseTo(FERRY_HALF_WIDTH);
      expect(bounds.min.x).toBeCloseTo(-FERRY_HALF_WIDTH);
      expect(bounds.min.z).toBeCloseTo(-FERRY_HALF_LENGTH);
      expect(bounds.max.z).toBeCloseTo(FERRY_HALF_LENGTH);
      for (const g of [body, lights]) {
        const count = g.getAttribute("position").count;
        expect(g.getAttribute("color").count).toBe(count);
        expect(g.getAttribute("normal").count).toBe(count);
        expect(Number.isFinite(g.boundingSphere!.radius)).toBe(true);
        expect(g.groups).toHaveLength(0);
      }
    }
    expect(far.body.getAttribute("position").count).toBeLessThan(
      near.body.getAttribute("position").count / 10,
    );
    expect(near.body.getAttribute("position").count / 3).toBeLessThan(5500);
    for (const g of [near.body, near.lights, far.body, far.lights]) g.dispose();
  });
  it("shortens the wake at low speed, keeps it at river level and hides it in port or at distance", () => {
    const { geometry, foam } = buildWake();
    const materials = createTransitMaterials();
    const wake = new Mesh(geometry, materials.wake);
    expect(materials.wake.forceSinglePass).toBe(true);
    expect(geometry.getAttribute("color").itemSize).toBe(4);
    expect(geometry.getAttribute("position").count).toBe(geometry.getAttribute("uv").count);
    expect(foam.image.width * foam.image.height).toBe(4096);
    positionWake(wake, 0, 0.2, 0);
    expect(wake.visible).toBe(false);
    positionWake(wake, 9, 0.32, 0);
    expect(wake.visible).toBe(true);
    expect(wake.position.y + 0.32).toBeCloseTo(WATER_LEVEL + 0.038);
    const full = wake.scale.z;
    positionWake(wake, 3, 0.08, 0);
    expect(wake.scale.z).toBeCloseTo(full / 3);
    expect(wake.position.y + 0.08).toBeCloseTo(WATER_LEVEL + 0.038);
    positionWake(wake, 9, 0.2, 550);
    expect(wake.visible).toBe(false);
    geometry.dispose();
    foam.dispose();
    Object.values(materials).forEach((m) => m.dispose());
  });
});
