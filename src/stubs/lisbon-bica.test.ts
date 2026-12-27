import { Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { createBica, trimLine } from "./lisbon-bica";

vi.mock("../assets/city-models", () => ({ loadCityModel: async () => undefined }));
vi.stubGlobal("window", { addEventListener: () => {} });

const line = {
  id: "way/1378977865",
  points: [
    { x: 0, z: 0 },
    { x: 0, z: 100 },
    { x: 0, z: 230 },
  ],
} as unknown as Parameters<typeof createBica>[2];
const street = { getHeightAt: (_x: number, z: number) => 60 - z * 0.16, deckCount: () => 0 };

describe("Ascensor da Bica", () => {
  it("keeps the camera and collision box clear of the square with or without a sculpt", () => {
    const scene = new Scene();
    const body = { set: vi.fn(), remove: vi.fn() };
    const bica = createBica(scene, street, line, true, {
      physics: { addKinematicBox: () => body },
    });
    expect(bica.nearby(bica.start)).toBe(true);
    expect(bica.start.z).toBeLessThan(bica.state.position.z - 3.1);
    bica.step(0, bica.start);
    const rails = scene.getObjectByName("Bica grooved steel rails") as import("three").Mesh;
    rails.geometry.computeBoundingBox();
    expect(rails.geometry.boundingBox!.min.z).toBeCloseTo(4.9);
    const [position, , grade] = body.set.mock.calls[0]!;
    expect(position.y).toBeCloseTo(street.getHeightAt(0, 8) + 0.1);
    expect(grade).toBeCloseTo(-Math.atan(0.16));
    bica.step(0.1, { x: 500, y: 0, z: 0 });
    expect(body.remove).toHaveBeenCalledOnce();
  });

  it("trims both ends of the track and keeps what lies between", () => {
    expect(trimLine(line, 8, 5).points).toEqual([
      { x: 0, z: 8 },
      { x: 0, z: 100 },
      { x: 0, z: 225 },
    ]);
    expect(trimLine(line, 120, 0).points[0]).toEqual({ x: 0, z: 120 });
  });

  it("waits clear of the square, runs to Rua de São Paulo and uses one kerb both ways", () => {
    const bica = createBica(new Scene(), street, line, false);
    const focus = { x: 0, y: 0, z: 110 };
    const kerbs = new Map<string, { x: number; y: number; z: number }>();
    expect(bica.state.position.z).toBeCloseTo(8);
    for (let step = 0; step < 6000 && kerbs.size < 4; step++) {
      bica.step(1 / 20, focus);
      const { doorOpen, currentStopId, direction } = bica.state;
      if (!doorOpen || kerbs.has(`${currentStopId}${direction}`)) continue;
      if (!bica.board()) continue;
      kerbs.set(`${currentStopId}${direction}`, bica.alight()!.position);
    }
    expect([...kerbs.keys()].some((key) => key.startsWith("bica-portal"))).toBe(true);
    expect([...kerbs.keys()].some((key) => key.startsWith("calhariz"))).toBe(true);
    // Heading south (+Z), the downhill right-hand kerb is to the west.
    for (const { x, y, z } of kerbs.values()) {
      expect(x).toBeCloseTo(-2.15);
      expect(y).toBeCloseTo(street.getHeightAt(x, z));
    }
    const [obstacle] = bica.obstacles;
    expect(obstacle).toMatchObject({ kind: "tram", halfLength: 3.1 });
    bica.step(1 / 20, { x: 5000, y: 0, z: 0 });
    expect(bica.obstacles).toEqual([]);
  });
});
