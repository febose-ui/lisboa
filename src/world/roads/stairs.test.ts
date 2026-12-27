import { expect, it } from "vitest";
import { createPath } from "./polyline";
import { stairCount } from "./stairs";
import { createRoadsFixture } from "./fixtures";
const edge = {
  ...createRoadsFixture().chunk.roads[0]!,
  class: "path" as const,
  layer: 0,
  bridge: false,
  tunnel: false,
  name: "Escadinhas do Terreiro do Trigo",
};
const flight = createPath([
  { x: 629, y: 14.13, z: -279 },
  { x: 620, y: 18.09, z: -289 },
]);
it("fits the rise in either direction and respects minimum tread depth", () => {
  expect(stairCount(edge, flight)).toBe(26);
  expect(
    stairCount(
      edge,
      createPath([
        { x: 0, y: 5, z: 0 },
        { x: 2, y: 0, z: 0 },
      ]),
    ),
  ).toBe(7);
});
it("leaves ordinary lanes, decks, tunnels and flat landings intact", () => {
  for (const change of [
    { name: "Beco das Canas" },
    { bridge: true },
    { tunnel: true },
    { layer: 1 },
    { class: "pedestrian" as const },
  ]) {
    expect(stairCount({ ...edge, ...change }, flight)).toBe(0);
  }
  expect(
    stairCount(
      edge,
      createPath([
        { x: 1, y: 0, z: 0 },
        { x: 8, y: 0.1, z: 0 },
      ]),
    ),
  ).toBe(0);
});
