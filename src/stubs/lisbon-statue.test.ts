import { Box3, type Mesh } from "three";
import { expect, it } from "vitest";
import { DOM_JOSE_STATUE, buildDomJoseStatue } from "./lisbon-statue";

it("builds the D. José I monument in two draws at its surveyed footprint and height", () => {
  const statue = buildDomJoseStatue(3.3);
  const meshes = statue.group.children as Mesh[];
  expect(meshes).toHaveLength(2);
  const bounds = new Box3().setFromObject(statue.group);
  expect(bounds.min.y).toBeCloseTo(3.3, 1);
  expect(bounds.max.y - bounds.min.y).toBeGreaterThan(DOM_JOSE_STATUE.heightM - 1.5);
  expect(bounds.max.y - bounds.min.y).toBeLessThan(DOM_JOSE_STATUE.heightM + 1.5);
  // The mapped footprint spans about 15 m by 14 m around the centroid.
  expect(bounds.max.x - bounds.min.x).toBeLessThan(16);
  expect(bounds.max.z - bounds.min.z).toBeLessThan(14);
  const centreX = (bounds.min.x + bounds.max.x) / 2;
  expect(centreX).toBeCloseTo(DOM_JOSE_STATUE.centre.x, 0);
  for (const mesh of meshes) expect(mesh.castShadow).toBe(true);
  statue.dispose();
});
