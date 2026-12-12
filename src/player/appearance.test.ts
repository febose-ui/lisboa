import { SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { createPlayerRig } from "./rig";

function playerMesh() {
  const rig = createPlayerRig();
  const mesh = rig.group.children.find((child) => child instanceof SkinnedMesh);
  if (!mesh) throw new Error("player rig has no skinned mesh");
  return { rig, mesh };
}

describe("player appearance geometry", () => {
  it("stays within the hero triangle budget with few material groups", () => {
    const { rig, mesh } = playerMesh();
    const geometry = mesh.geometry;
    const triangles = (geometry.index?.count ?? 0) / 3;
    // Roughly double the old blocky walker, still trivial for one character.
    expect(triangles).toBeGreaterThan(7000);
    expect(triangles).toBeLessThan(20000);
    expect(geometry.groups.length).toBeLessThanOrEqual(8);
    expect(Array.isArray(mesh.material)).toBe(true);
    rig.dispose();
  });

  it("keeps the head including hair close to one seventh of standing height", () => {
    const { rig, mesh } = playerMesh();
    const joints = mesh.geometry.getAttribute("skinIndex");
    const positions = mesh.geometry.getAttribute("position");
    const head = mesh.skeleton.bones.indexOf(rig.parts.head);
    const heights = Array.from({ length: joints.count }, (_, i) => i)
      .filter((i) => joints.getX(i) === head)
      .map((i) => positions.getY(i));
    const ratio = rig.height / (Math.max(...heights) - Math.min(...heights));
    expect(ratio).toBeGreaterThan(7);
    expect(ratio).toBeLessThan(8);
    rig.dispose();
  });

  it("keeps skin weights normalized and inside the skeleton", () => {
    const { rig, mesh } = playerMesh();
    const geometry = mesh.geometry;
    const joints = geometry.getAttribute("skinIndex");
    const weights = geometry.getAttribute("skinWeight");
    const boneCount = mesh.skeleton.bones.length;
    expect(boneCount).toBe(13);
    for (let i = 0; i < weights.count; i++) {
      const total = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      expect(total).toBeCloseTo(1, 5);
      expect(joints.getX(i)).toBeLessThan(boneCount);
      expect(joints.getY(i)).toBeLessThan(boneCount);
    }
    rig.dispose();
  });

  it("has finite positions, normals and colours everywhere", () => {
    const { rig, mesh } = playerMesh();
    const geometry = mesh.geometry;
    for (const name of ["position", "normal", "color"] as const) {
      const attribute = geometry.getAttribute(name);
      expect(attribute).toBeDefined();
      for (let i = 0; i < attribute.count; i++) {
        expect(Number.isFinite(attribute.getX(i))).toBe(true);
        expect(Number.isFinite(attribute.getY(i))).toBe(true);
        expect(Number.isFinite(attribute.getZ(i))).toBe(true);
      }
    }
    rig.dispose();
  });

  it("stands 1.8 m tall with both feet on the ground plane", () => {
    const { rig, mesh } = playerMesh();
    const position = mesh.geometry.getAttribute("position");
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    for (let i = 0; i < position.count; i++) {
      minY = Math.min(minY, position.getY(i));
      maxY = Math.max(maxY, position.getY(i));
      minZ = Math.min(minZ, position.getZ(i));
    }
    // Soles touch the ground and the crown stays at the rigged height.
    expect(minY).toBeGreaterThan(-0.02);
    expect(minY).toBeLessThan(0.02);
    expect(maxY).toBeGreaterThan(1.74);
    expect(maxY).toBeLessThan(1.86);
    // The character faces -Z, shoes point forwards.
    expect(minZ).toBeLessThan(-0.12);
    rig.dispose();
  });

  it("recolours only jacket cloth with setJacket", () => {
    const { rig, mesh } = playerMesh();
    const colours = mesh.geometry.getAttribute("color");
    const before = [];
    for (let i = 0; i < colours.count; i += 97)
      before.push([colours.getX(i), colours.getY(i), colours.getZ(i), i]);
    expect(rig.setJacket).toBeDefined();
    rig.setJacket!("#8c2f2f");
    const changed = before.filter(
      ([r, g, b, i]) =>
        Math.abs(colours.getX(i) - r) > 1e-4 ||
        Math.abs(colours.getY(i) - g) > 1e-4 ||
        Math.abs(colours.getZ(i) - b) > 1e-4,
    );
    // Some vertices change, none of them turn the skin tone, some stay fixed.
    expect(changed.length).toBeGreaterThan(3);
    expect(changed.length).toBeLessThan(before.length);
    const cloth = mesh.geometry.groups.find(
      (group: { materialIndex?: number }) => group.materialIndex === 1,
    )!;
    const clothIndices = new Set(
      mesh.geometry.index!.array.slice(cloth.start, cloth.start + cloth.count),
    );
    for (const [, , , i] of changed) {
      expect(clothIndices.has(i)).toBe(true);
      // Recoloured vertices read as the new jacket red, never as skin.
      expect(colours.getX(i)).toBeGreaterThan(colours.getY(i) * 1.5);
    }
    rig.dispose();
  });
});
