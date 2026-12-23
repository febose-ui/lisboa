import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  type Camera,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import { createPropField, fadeCode, type FieldKind } from "./field";

const part = () => ({ geometry: new BoxGeometry(), material: new MeshStandardMaterial() });

function kind(extra: Partial<FieldKind> = {}): FieldKind {
  return {
    name: "tree",
    levels: [
      { parts: [part()], reach: 20 },
      { parts: [part()], reach: 100 },
      { parts: [part()], reach: 500 },
    ],
    shadows: [{ geometry: new BoxGeometry(), reach: 60 }],
    radius: 1,
    middle: 0,
    ...extra,
  };
}

const at = (x: number, z: number, scale = 1) =>
  new Matrix4().makeScale(scale, scale, scale).setPosition(x, 0, z);

const plantRow = (distances: readonly number[], extra?: Partial<FieldKind>) => {
  const field = createPropField();
  field.define(kind(extra));
  field.plant(
    "a",
    distances.map((x) => ({ kind: "tree", matrix: at(x, 0) })),
  );
  field.update({ x: 0, y: 0, z: 0 });
  return field;
};

describe("prop field", () => {
  it("draws each item at the level for its distance and drops it past the last", () => {
    expect(plantRow([5, 50, 200, 900]).counts().tree).toEqual({
      levels: [1, 1, 1],
      shadows: [2],
    });
  });

  it("cross-fades neighbouring levels with complementary pixels", () => {
    const field = plantRow([21]);
    expect(field.counts().tree!.levels).toEqual([1, 1, 0]);
    const codes = field.group.children
      .slice(0, 2)
      .map((mesh) => Math.floor((mesh as InstancedMesh).instanceColor!.getX(0) / 4));
    expect(codes[0]! - codes[1]!).toBe(32);
    expect(fadeCode(0, false)).toBe(1);
    expect(fadeCode(1, true)).toBe(63);
  });

  it("keeps positions identical between levels", () => {
    const field = plantRow([21]);
    const [near, mid] = field.group.children as InstancedMesh[];
    expect([...near!.instanceMatrix.array.slice(0, 16)]).toEqual([
      ...mid!.instanceMatrix.array.slice(0, 16),
    ]);
  });

  it("forgets a tile that streams out and grows past its first capacity", () => {
    const field = plantRow(Array.from({ length: 300 }, () => 5));
    expect(field.counts().tree!.levels[0]).toBe(300);
    field.fell("a");
    field.update({ x: 0, y: 0, z: 0 });
    expect(field.counts().tree!.levels).toEqual([0, 0, 0]);
  });

  it("shrinks the high ranks away far off while the others grow", () => {
    const field = createPropField();
    field.define(kind({ thin: { from: 200, to: 300, keep: 0.5, grow: 1.4 } }));
    field.plant("a", [
      { kind: "tree", matrix: at(400, 0), rank: 0.9 },
      { kind: "tree", matrix: at(400, 5), rank: 0.1 },
    ]);
    field.update({ x: 0, y: 0, z: 0 });
    expect(field.counts().tree!.levels).toEqual([0, 0, 1]);
    const far = field.group.children[2] as InstancedMesh;
    expect(far.instanceMatrix.getX(0)).toBeCloseTo(1.4);
  });

  it("culls behind the camera but leaves nearby items for reflections", () => {
    const field = plantRow([80]);
    field.plant("b", [
      { kind: "tree", matrix: at(0, -50) },
      { kind: "tree", matrix: at(0, 200) },
      { kind: "tree", matrix: at(0, 30) },
    ]);
    field.update({ x: 0, y: 0, z: 0 });
    const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
    camera.updateMatrixWorld();
    const mesh = field.group.children[0] as InstancedMesh;
    mesh.onBeforeRender(
      {} as WebGLRenderer,
      new Scene(),
      camera as Camera,
      mesh.geometry,
      mesh.material as MeshStandardMaterial,
      undefined as never,
    );
    field.fell("a");
    field.update({ x: 0, y: 0, z: 0 });
    // In view at 50 m; behind at 30 m in the plainest level; behind at 200 m gone.
    expect(field.counts().tree!.levels).toEqual([0, 1, 1]);
  });

  it("refreshes the main camera when a turn brings culled props back into view", () => {
    const field = plantRow([80]);
    const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
    const mesh = field.group.children[0] as InstancedMesh;
    const render = () =>
      mesh.onBeforeRender(
        {} as WebGLRenderer,
        new Scene(),
        camera as Camera,
        mesh.geometry,
        mesh.material as MeshStandardMaterial,
        undefined as never,
      );
    camera.lookAt(80, 0, 0);
    camera.updateMatrixWorld();
    render();
    expect(field.counts().tree!.levels).toEqual([0, 1, 0]);
    camera.lookAt(-50, 0, 0);
    camera.updateMatrixWorld();
    field.update({ x: 0, y: 0, z: 0 });
    expect(field.counts().tree!.levels).toEqual([0, 0, 0]);
    camera.lookAt(80, 0, 0);
    camera.updateMatrixWorld();
    field.update({ x: 0, y: 0, z: 0 });
    expect(field.counts().tree!.levels).toEqual([0, 1, 0]);
    void render;
  });

  it("shows shadow stand-ins to the sun only", () => {
    const field = plantRow([5]);
    const shadow = field.group.children[3] as InstancedMesh;
    expect(shadow.castShadow).toBe(true);
    for (const mesh of field.group.children.slice(0, 3)) expect(mesh.castShadow).toBe(false);
    const sun = new PerspectiveCamera();
    const render = [{}, new Scene(), sun, shadow.geometry, shadow.material, null] as const;
    (shadow.onBeforeRender as (...args: readonly unknown[]) => void)(...render);
    expect(shadow.count).toBe(0);
    (shadow.onBeforeShadow as (...args: readonly unknown[]) => void)({}, shadow, sun, sun);
    expect(shadow.count).toBe(1);
  });
});
