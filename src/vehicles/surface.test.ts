import { describe, expect, it } from "vitest";
import data from "./lisbon/surfaces.json";
import { createSurfaceGrid, stepWetness, surfaceGrip } from "./surface";

describe("road surfaces", () => {
  it("decodes run-length rows and answers outside them as asphalt", () => {
    // Row 0: cells 2–4 and 7 are stone.
    const grid = createSurfaceGrid({ cell: 8, rows: { "0": [2, 3, 2, 1] } });
    expect(grid.at(2 * 8 + 1, 3)).toBe("stone");
    expect(grid.at(4 * 8 + 7, 3)).toBe("stone");
    expect(grid.at(5 * 8 + 1, 3)).toBe("asphalt");
    expect(grid.at(7 * 8 + 4, 3)).toBe("stone");
    expect(grid.at(8 * 8 + 1, 3)).toBe("asphalt");
    expect(grid.at(2 * 8 + 1, -3)).toBe("asphalt");
  });

  it("knows Lisbon's stone streets from the mapped OSM surfaces", () => {
    const grid = createSurfaceGrid(data);
    // Points on the mapped centrelines (way midpoints).
    expect(grid.at(-18, -320)).toBe("stone"); // Rua Augusta
    expect(grid.at(630.9, -362)).toBe("stone"); // Rua de São Miguel, Alfama (way/45733412)
    expect(grid.at(795.6, -472.9)).toBe("stone"); // Rua dos Remédios (way/9258541)
    expect(grid.at(-924.4, -376.3)).toBe("asphalt"); // Calçada do Combro (way/149309263)
    expect(grid.at(-2657.9, 441.1)).toBe("asphalt"); // Avenida 24 de Julho (way/8169513)
  });

  it("orders grip: dry asphalt > wet asphalt ≈ dry stone > wet stone", () => {
    expect(surfaceGrip("asphalt", 0)).toBe(1);
    expect(surfaceGrip("asphalt", 1)).toBeCloseTo(0.8);
    expect(surfaceGrip("stone", 0)).toBeCloseTo(0.8);
    expect(surfaceGrip("stone", 1)).toBeCloseTo(0.55);
  });

  it("wets quickly in rain and dries slowly", () => {
    let wet = 0;
    for (let t = 0; t < 30; t++) wet = stepWetness(wet, 0.8, 1);
    expect(wet).toBeGreaterThan(0.9);
    let dry = 1;
    for (let t = 0; t < 30; t++) dry = stepWetness(dry, 0, 1);
    expect(dry).toBeGreaterThan(0.6);
    for (let t = 0; t < 600; t++) dry = stepWetness(dry, 0, 1);
    expect(dry).toBeLessThan(0.05);
  });
});
