import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Scene } from "three";
import { expect, it } from "vitest";
import { createLisbonStonework, stoneworkFacades } from "./lisbon-stonework";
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
  const bounds = { minX: -250, minZ: -250, maxX: 0, maxZ: 0 };
  expect(stoneworkFacades(geometry, bounds)).toEqual([
    { x: -200, y: 30, z: -120, nx: 1, nz: 0, width: 7, height: 13 },
  ]);
  expect(stoneworkFacades(geometry, { ...bounds, minX: -200 })).toHaveLength(0);

  const scene = new Scene();
  const stonework = createLisbonStonework(scene);
  const balconies = scene.getObjectByName("lisbon:balconies") as InstancedMesh;
  const ledges = scene.getObjectByName("lisbon:stonework") as InstancedMesh;
  const chimneys = scene.getObjectByName("lisbon:chimneys") as InstancedMesh;
  stonework.add("-1,-1", bounds, geometry);
  stonework.update({ x: -194, y: 32, z: -114 });
  expect(balconies.count).toBe(3);
  expect(ledges.count).toBe(12);
  expect(chimneys.count).toBe(1);
  stonework.update({ x: -240, y: 32, z: -114 });
  expect(balconies.count + ledges.count + chimneys.count).toBe(0);
  stonework.remove("-1,-1");
  stonework.update({ x: -194, y: 32, z: -114 });
  expect(balconies.count + ledges.count).toBe(0);
  stonework.dispose();
  expect(scene.children).toHaveLength(0);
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
