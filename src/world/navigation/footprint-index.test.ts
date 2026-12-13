import { expect, it } from "vitest";
import { indexFootprints, inside } from "./footprint-index";

function square(a: number, b: number) {
  return [
    { x: a, z: a },
    { x: a, z: b },
    { x: b, z: b },
    { x: b, z: a },
  ];
}

it("matches direct polygon checks across negative cells, boundaries and courtyards", () => {
  const footprints = [
    { outer: square(-39, 38), holes: [square(-18, 17)] },
    { outer: square(60, 77), holes: [] },
    { outer: [], holes: [] },
  ];
  const occupied = indexFootprints(footprints.map((footprint) => ({ footprint })));
  for (let x = -48; x <= 80; x += 2)
    for (let z = -49; z <= 80; z += 3) {
      const point = { x, z };
      expect(occupied(point)).toBe(
        footprints.some((f) => inside(point, f.outer) && !f.holes.some((h) => inside(point, h))),
      );
    }
});

it("checks oversized polygons without filling the whole grid", () => {
  const occupied = indexFootprints([
    { footprint: { outer: square(-10000, 10000), holes: [square(-16, 16)] } },
  ]);
  expect(occupied({ x: 0, z: 0 })).toBe(false);
  expect(occupied({ x: 8000, z: 8000 })).toBe(true);
  expect(occupied({ x: 20000, z: 0 })).toBe(false);
});
