import { BufferGeometry, Float32BufferAttribute } from "three";
import { expect, it } from "vitest";
import type { WorldChunk } from "../contracts";
import { buildChunkBuildingGeometry } from "../world/buildings";
import { addLisbonFacadeCoordinates, parseOsmColour, surveyedBuildingPaint } from "./lisbon-style";

it("anchors facade coordinates to the wall base and marks gable fills for plain plaster", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [
        -200, 30, -120, -200, 43, -120, -200, 43, -113, -200, 30, -113, -200, 43, -120, -200, 43,
        -113, -198, 43, -113, -200, 43, -120, -200, 48, -116, -200, 43, -113,
      ],
      3,
    ),
  );
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute(
      [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
      3,
    ),
  );
  geometry.setAttribute(
    "buildingGable",
    new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 1, 1, 1], 1),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9]);

  expect(addLisbonFacadeCoordinates(geometry)).toBe(2);
  expect([...geometry.getAttribute("lisbonFacade").array]).toEqual([
    0, 0, 7, 13, 0, 13, 7, 13, 7, 13, 7, 13, 7, 0, 7, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    -1, 0, 0, 0, -1, 0, 0, 0, -1, 0,
  ]);
  geometry.dispose();
});

it("reads surveyed OSM colours as softened linear plaster and ignores malformed values", () => {
  const yellow = parseOsmColour("#dbbe39");
  expect(yellow).toBeDefined();
  const [r, g, b] = yellow!;
  expect(r).toBeGreaterThan(b);
  expect(g).toBeGreaterThan(b);
  expect(parseOsmColour("DarkKhaki")).toBeDefined();
  expect(parseOsmColour("#C96B81;white")).toEqual(parseOsmColour("#c96b81"));
  expect(parseOsmColour("not-a-colour")).toBeUndefined();
  expect(parseOsmColour(undefined)).toBeUndefined();
  for (const channel of parseOsmColour("fuchsia")!) expect(channel).toBeLessThanOrEqual(1);
  expect(
    surveyedBuildingPaint({
      id: "way/1",
      tags: { "roof:colour": "#bf5d24" },
      footprint: { outer: [], holes: [] },
    }),
  ).toEqual({ roof: parseOsmColour("#bf5d24") });
});

it("keeps a mall roof one sheet finish and level across a tile cut", () => {
  const tag = { building: "retail", shop: "mall", "building:levels": "2" };
  const box = (minX: number, maxX: number) => [
    { x: minX, z: 90 },
    { x: maxX, z: 90 },
    { x: maxX, z: 170 },
    { x: minX, z: 170 },
  ];
  const whole = { outer: box(200, 320), holes: [] };
  const tile = (column: number) =>
    ({
      id: `${column},0`,
      lod: 0,
      bounds: { minX: column * 250, minZ: 0, maxX: (column + 1) * 250, maxZ: 250 },
      roads: [],
      props: [],
      buildings: [
        {
          id: "way/9",
          tags: tag,
          footprint: { outer: box(column === 0 ? 200 : 250, column === 0 ? 250 : 320), holes: [] },
        },
      ],
    }) as unknown as WorldChunk;
  const build = (column: number) =>
    buildChunkBuildingGeometry(tile(column), {
      paint: surveyedBuildingPaint,
      pitchedRoofs: true,
      skipSeamWalls: false,
      whole: () => ({ footprint: whole, ground: [0, 0], storeys: 2 }),
    });
  const parts = [build(0), build(1)];
  try {
    const seam = parts.map(({ geometry }) => {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const color = geometry.getAttribute("color");
      const style = geometry.getAttribute("lisbonStyle");
      const rows: string[] = [];
      for (let index = 0; index < position.count; index += 1) {
        if (Math.abs(position.getX(index) - 250) > 1e-4 || normal.getY(index) < 0.9) continue;
        rows.push(
          [
            position.getY(index),
            position.getZ(index),
            color.getX(index),
            color.getY(index),
            style.getW(index),
          ]
            .map((value) => value.toFixed(4))
            .join(","),
        );
      }
      return [...new Set(rows)].sort();
    });
    expect(parts[0]!.stats.pitchedRoofs).toBe(0);
    expect(parts[1]!.stats.pitchedRoofs).toBe(0);
    expect(seam[0]!.length).toBeGreaterThan(1);
    expect(seam[0]).toEqual(seam[1]);
    for (const { geometry } of parts) {
      const normal = geometry.getAttribute("normal");
      const position = geometry.getAttribute("position");
      const color = geometry.getAttribute("color");
      let roof = 0;
      for (let index = 0; index < position.count; index += 1) {
        if (normal.getY(index) < 0.9) continue;
        roof += 1;
        // The sheet finish is grey, never terracotta clay.
        expect(Math.abs(color.getX(index) - color.getY(index))).toBeLessThan(0.02);
        expect(color.getX(index)).toBeGreaterThan(0.55);
      }
      expect(roof).toBeGreaterThan(1);
      geometry.dispose();
    }
  } finally {
    for (const { geometry } of parts) geometry.dispose();
  }
});
