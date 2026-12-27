import { expect, it } from "vitest";
import { Vector3, type BufferGeometry } from "three";
import { readFileSync, readdirSync } from "node:fs";
import { artGeometry, mirrorX, type ArtFile } from "./mesh";
import player from "./player.json";
import torreao from "./torreao.json";

function agreement(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.index!;
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let agree = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
    c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
    n.fromBufferAttribute(normal, index.getX(i));
    if (b.cross(c).dot(n) >= 0) agree++;
  }
  return agree / (index.count / 3);
}

it("keeps winding and normals together through export and reflection", () => {
  for (const key of ["head", "hair", "hand", "eye"]) {
    const geometry = artGeometry(player, key);
    expect(agreement(geometry), key).toBeGreaterThan(0.97);
    expect(agreement(mirrorX(geometry)), `${key} mirrored`).toBeGreaterThan(0.97);
    geometry.dispose();
  }
});

it("rejects a part the file does not contain", () => {
  expect(() => artGeometry(player, "wing")).toThrow("Missing art part wing");
});

it("decodes independent, editable vertex and index buffers even for repeated pavilions", () => {
  const west = artGeometry(torreao, "stone");
  const east = artGeometry(torreao, "stone");
  for (const name of ["position", "normal", "color", "uv"]) {
    const left = west.getAttribute(name);
    const right = east.getAttribute(name);
    expect(left.array).toBeInstanceOf(Float32Array);
    expect(left.getX(0)).toBe(right.getX(0));
    left.setX(0, left.getX(0) + 1);
    expect(left.getX(0)).not.toBe(right.getX(0));
  }
  west.index!.setX(0, west.index!.getX(0) + 1);
  expect(west.index!.getX(0)).not.toBe(east.index!.getX(0));
  west.dispose();
  east.dispose();
});

it("draws the same triangles from every packed file as from the one Blender wrote", async () => {
  const folder = new URL("./", import.meta.url);
  const packed = import.meta.glob<ArtFile>("./*.json", { eager: true, import: "default" });
  const names = readdirSync(folder).filter((name) => name.endsWith(".json"));
  expect(Object.keys(packed)).toHaveLength(names.length);
  const corners = (geometry: BufferGeometry) =>
    ["position", "normal", "uv", "color"].map((name) => {
      const attribute = geometry.getAttribute(name);
      if (!attribute) return undefined;
      return Float32Array.from({ length: geometry.index!.count * attribute.itemSize }, (_, i) =>
        attribute.getComponent(
          geometry.index!.getX(Math.floor(i / attribute.itemSize)),
          i % attribute.itemSize,
        ),
      );
    });
  for (const name of names) {
    const plain = JSON.parse(readFileSync(new URL(name, folder), "utf8")) as ArtFile;
    const file = packed["./" + name]!;
    expect(Object.keys(file.parts)).toEqual(Object.keys(plain.parts));
    for (const key of Object.keys(plain.parts)) {
      expect("packed" in file.parts[key]!, name).toBe(true);
      const same = corners(artGeometry(file, key)).every((values, i) => {
        const wanted = corners(artGeometry(plain, key))[i];
        return values === undefined
          ? wanted === undefined
          : Buffer.from(values.buffer).equals(Buffer.from(wanted!.buffer));
      });
      expect(same, name + " " + key).toBe(true);
    }
  }
});
