import { contactArc } from "./tram-model";
import { worstFlashesPerSecond } from "../../game/photosensitivity";
import { expect, it } from "vitest";
import { Vector3, Raycaster, Mesh } from "three";
import {
  buildTramGeometry,
  createTransitMaterials,
  TRAM_HALF_WIDTH,
  TRAM_HALF_LENGTH,
} from "./models";
it("keeps the wheels on the rails and the trolley shoe on the overhead", () => {
  const geometry = buildTramGeometry();
  const bounds = geometry.body.boundingBox!;
  expect(bounds.min.y).toBeCloseTo(0);
  expect(bounds.max.y).toBeCloseTo(5.59, 1);
  expect(bounds.max.x).toBeLessThan(TRAM_HALF_WIDTH + 0.15);
  expect(bounds.max.z).toBeLessThan(TRAM_HALF_LENGTH + 0.35);
  for (const part of Object.values(geometry)) {
    const normals = part.getAttribute("normal");
    let shortest = 1;
    const normal = new Vector3();
    for (let i = 0; i < normals.count; i += 3)
      shortest = Math.min(shortest, normal.fromBufferAttribute(normals, i).lengthSq());
    expect(shortest).toBeCloseTo(1);
    part.dispose();
  }
});
it("keeps the cab windows clear at both ends, with the headlamp lens ahead of the trim", () => {
  const geometry = buildTramGeometry();
  const materials = createTransitMaterials();
  const body = new Mesh(geometry.body, materials.body),
    glass = new Mesh(geometry.glazing, materials.tramGlass),
    lights = new Mesh(geometry.lights, materials.lights);
  expect(materials.tramGlass.transparent).toBe(true);
  expect(materials.tramGlass.depthWrite).toBe(false);
  for (const end of [-1, 1]) {
    const ray = new Raycaster(new Vector3(0, 2.1, 6 * end), new Vector3(0, 0, -end), 0, 3);
    expect(ray.intersectObject(glass).length).toBeGreaterThan(0);
    expect(ray.intersectObject(body)).toHaveLength(0);
    ray.ray.origin.y = 1.215;
    expect(ray.intersectObject(lights)[0]!.distance).toBeLessThan(
      ray.intersectObject(body)[0]!.distance,
    );
  }
  for (const item of [...Object.values(geometry), ...Object.values(materials)]) item.dispose();
});

it("limits night contact arcs and suppresses them at stops or with reduced flashing", () => {
  const samples = Array.from({ length: 1200 }, (_, i) => contactArc(i / 60, 1.713, 5, 1, false));
  expect(worstFlashesPerSecond(samples, 60)).toBe(1);
  expect(contactArc(0, 0, 0, 1, false)).toBe(0);
  expect(contactArc(0, 0, 4, 0, false)).toBe(0);
  expect(contactArc(0, 0, 4, 1, true)).toBe(0);
  expect(contactArc(0, 0, 4, 1, false)).toBe(1);
});
