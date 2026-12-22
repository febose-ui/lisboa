import { describe, expect, it } from "vitest";
import { createLayerCrossingFixture } from "../world/roads/fixtures";
import { createPlaceNames } from "./lisbon-places";

const { chunk } = createLayerCrossingFixture();
const x = 1000;
const z = 1000;
const road = (name: string, offset: number, tunnel = false) => ({
  ...chunk.roads[0]!,
  id: name,
  name,
  tunnel,
  points: [
    { x: x - 60, y: 0, z: z + offset },
    { x: x + 60, y: 0, z: z + offset },
  ],
});
const loaded = new Map([
  [
    chunk.id,
    {
      ...chunk,
      bounds: { minX: 900, minZ: 900, maxX: 1150, maxZ: 1150 },
      roads: [road("Rua Longe", 15), road("Rua Perto", 6), road("Metro", 1, true)],
    },
  ],
]);

describe("place names", () => {
  it("names the nearest street and ignores tunnels below it", () => {
    expect(createPlaceNames(loaded, { x: 0, z: 0 }).at({ x, z })).toBe("Rua Perto, Lisboa");
  });

  it("keeps the opening label until the player sets off", () => {
    const places = createPlaceNames(loaded, { x, z });
    expect(places.at({ x: x + 5, z })).toBeUndefined();
    expect(places.at({ x: x + 30, z })).toBe("Rua Perto, Lisboa");
    expect(places.at({ x, z })).toBe("Rua Perto, Lisboa");
  });

  it("names squares and leaves the label alone away from named streets", () => {
    const places = createPlaceNames(loaded, { x: 5000, z: 5000 });
    expect(places.at({ x: 0, z: 0 })).toBe("Praça do Comércio, Lisboa");
    expect(places.at({ x, z: z + 100 })).toBeUndefined();
  });
});
