import { readFileSync } from "node:fs";
import { Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { bakeTransitModel, createSculptMaterials } from "./sculpted";

const budgets = {
  tram: [34000, 1800],
  ferry: [46000, 2100],
  bica: [27000, 1200],
  lavra: [27000, 1200],
  gloria: [27000, 1200],
} as const;

for (const name of Object.keys(budgets) as (keyof typeof budgets)[]) {
  it(`loads the shipped ${name} with lit fittings, usable normals and two bounded LODs`, async () => {
    const bytes = readFileSync(new URL(`../../assets/models/${name}.glb`, import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
    const materials = createSculptMaterials();
    const kit = bakeTransitModel(scene, name, materials, false)!;
    const { object } = kit.car();
    expect(object.levels).toHaveLength(2);
    const detailed = object.levels[0]!.object;
    for (const part of ["lamp", "glass", "painted"])
      expect(detailed.getObjectByName(`${name}:${part}`)).toBeDefined();
    if (name !== "tram" && name !== "ferry")
      for (let i = 0; i < 3; i++) expect(scene.getObjectByName(`${name}-cabin-${i}`)).toBeDefined();
    for (const [index, level] of object.levels.entries()) {
      let triangles = 0;
      const normal = new Vector3();
      const bottom = new Vector3();
      let up = 0;
      let down = 0;
      level.object.traverse((mesh) => {
        if (!(mesh instanceof Mesh)) return;
        const g = mesh.geometry;
        triangles += (g.index?.count ?? g.attributes.position.count) / 3;
        const normals = g.getAttribute("normal");
        expect(g.getAttribute("color").count).toBe(normals.count);
        for (let i = 0; i < normals.count; i++) {
          normal.fromBufferAttribute(normals, i);
          if (!(Math.abs(normal.lengthSq() - 1) < 0.02))
            throw Error(`${mesh.name}: invalid normal`);
          bottom.fromBufferAttribute(g.getAttribute("position"), i);
          if (normal.y < -0.8 && bottom.y < 1) down++;
          if (normal.y > 0.8 && bottom.y > 1) up++;
        }
      });
      expect(up).toBeGreaterThan(10);
      expect(down).toBeGreaterThan(10);
      expect(triangles).toBeLessThanOrEqual(budgets[name][index]!);
    }
    kit.dispose();
    materials.dispose();
  });
}
