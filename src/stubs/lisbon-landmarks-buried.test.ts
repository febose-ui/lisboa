import { expect, it } from "vitest";
import { makeArea, makeChunk, makeGrid } from "../world/terrain/test-helpers";
import { prepareLisbonLandmarkChunk } from "./lisbon-landmarks";

it("raises no walls over kerbs and underground structures mapped as buildings", () => {
  const building = (id: string, tags: Record<string, string>) =>
    makeArea(id, { building: "yes", ...tags }, -5200, 20, -5180, 40);
  const bounds = { minX: -5250, minZ: 0, maxX: -5000, maxZ: 250 };
  const chunk = prepareLisbonLandmarkChunk({
    ...makeChunk("-21,0", makeGrid(bounds, 2, 2, [4, 4, 4, 4])),
    buildings: [
      building("house", {}),
      building("car-park", { location: "underground" }),
      building("kerb", { barrier: "kerb" }),
    ],
  });
  expect(chunk.buildings.map(({ id }) => id)).toEqual(["house"]);
});
