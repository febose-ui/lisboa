import { Mesh, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { createLisbonTransit, TRAM_28E } from "./index";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));

describe("28E overhead equipment", () => {
  it("builds contact wire and support poles around the visible track", () => {
    const scene = new Scene();
    const transit = createLisbonTransit(scene, {
      getHeightAt: () => 12,
      raycastGround: () => undefined,
    });
    const focus = TRAM_28E.points[Math.floor(TRAM_28E.points.length / 3)]!;
    transit.update(0.1, { x: focus.x, y: 12, z: focus.z }, [], 0, []);
    const overhead = scene.getObjectByName("tram-overhead-wires") as Mesh;
    const positions = overhead.geometry.getAttribute("position");
    expect(positions.count).toBeGreaterThan(500);
    const ys = [];
    for (let i = 0; i < positions.count; i += Math.max(1, Math.floor(positions.count / 100)))
      ys.push(positions.getY(i));
    expect(Math.max(...ys)).toBeGreaterThan(17.5);
    expect(Math.min(...ys)).toBeLessThan(13);
    transit.dispose();
  });
});
