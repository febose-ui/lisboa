import { readFileSync } from "node:fs";
import { Vector3, MeshStandardMaterial, BoxGeometry, Matrix4 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { bakeSculpts, sculptSource, setSculptDetail } from "./sculpts";

it("keeps the shared crane uploaded until its final site unloads", () => {
  const crane = new BoxGeometry();
  let released = 0;
  crane.addEventListener("dispose", () => released++);
  const parts = new Map([["guindaste", crane]]);
  const a = sculptSource(parts);
  const b = sculptSource(parts);
  const material = new MeshStandardMaterial();
  a.model("guindaste", material, 200);
  a.rows("guindaste", material, [new Matrix4()], 200);
  b.model("guindaste", material, 200);
  a.dispose();
  a.dispose();
  expect(released).toBe(0);
  b.dispose();
  expect(released).toBe(1);
  material.dispose();
});

const exports: [string, number, string[]][] = [
  ["arch", 142000, ["arch", "arch-1", "arch-2"]],
  ["columns", 180000, ["rossio_stone", "obelisk_bronze", "marques_bronze", "pedestal_stone"]],
  [
    "bridge",
    30000,
    ["ponte-tower", "ponte-truss-a", "ponte-truss-b", "ponte-pier", "ponte-anchorage"],
  ],
  ["castle", 38000, ["castelo", "castelo-tower", "castelo-belltower"]],
  [
    "jeronimos",
    39000,
    ["jeronimos-bay", "jeronimos-church", "jeronimos-portal", "jeronimos-tower"],
  ],
  ["santa-justa", 48000, ["santa-justa", "santa-justa-cabin"]],
  ["padrao", 58000, ["padrao"]],
  ["cristo-rei", 50000, ["cristo-rei"]],
  ["harbour", 34000, ["guindaste", "fragata", "submarino", "doca"]],
  ["fittings", 12000, ["posto", "arca", "armadura", "retabulo"]],
];

for (const [name, budget, required] of exports) {
  it(`checks the baked parts, orientation, triangle budget and distance swaps of ${name}`, async () => {
    const file = readFileSync(new URL(`../../../assets/models/${name}.glb`, import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, "");
    if (name === "arch") {
      const near = readFileSync(new URL("../../../assets/models/arch-near.glb", import.meta.url));
      const detail = await new GLTFLoader().parseAsync(Uint8Array.from(near).buffer, "");
      expect(scene.children.map((part) => part.name).sort()).toEqual(["arch-1", "arch-2"]);
      expect(detail.scene.children.map((part) => part.name)).toEqual(["arch"]);
      scene.add(...detail.scene.children);
    }
    const parts = bakeSculpts(scene);
    const source = sculptSource(parts);
    const material = new MeshStandardMaterial();
    const counts = new Map<string, number>();
    let triangles = 0;
    let up = 0;
    let down = 0;
    const normal = new Vector3();
    for (const [key, shape] of parts) {
      const vertices = shape.getAttribute("position");
      const normals = shape.getAttribute("normal");
      expect(normals.count).toBe(vertices.count);
      expect(shape.getAttribute("color").count).toBe(vertices.count);
      const count = (shape.index?.count ?? vertices.count) / 3;
      counts.set(key, count);
      triangles += count;
      for (let i = 0; i < normals.count; i++) {
        normal.fromBufferAttribute(normals, i);
        if (!(Math.abs(normal.lengthSq() - 1) < 0.02))
          throw Error(`Invalid normal on ${key} at ${i}`);
        if (normal.y > 0.85) up++;
        if (normal.y < -0.85) down++;
      }
    }
    expect(up).toBeGreaterThan(10);
    expect(down).toBeGreaterThan(10);
    expect(triangles).toBeLessThanOrEqual(budget);
    for (const key of required) {
      expect(source.has(key), key).toBe(true);
      if (key === "posto") expect(counts.get(key)).toBeLessThan(400);
      if (name === "arch" || name === "fittings" || key === "santa-justa-cabin") continue;
      if (name === "columns") {
        expect(counts.get(key + "-2")).toBeLessThan(counts.get(key + "-1")!);
        expect(counts.get(key + "-1")).toBeLessThan(counts.get(key)!);
        continue;
      }
      const lod = source.model(key, material, 100);
      expect(lod.levels).toHaveLength(2);
      expect(counts.get(key + "-far")).toBeLessThan(counts.get(key)!);
      setSculptDetail(lod, 0.68);
      expect(lod.levels[1]!.distance).toBeCloseTo(68);
      setSculptDetail(lod, 1);
      expect(lod.levels[1]!.distance).toBe(100);
    }
    source.dispose();
    material.dispose();
  });
}
