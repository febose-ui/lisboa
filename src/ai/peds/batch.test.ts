import { PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { Color, SRGBColorSpace } from "three";
import { PEDESTRIAN_PALETTE, createPedestrianBatch, createPedestrianGeometry } from "./batch";
import { createPlazaFixture } from "./fixtures";
import { createPedestrianSystem } from "./system";

const fixture = createPlazaFixture();

describe("pedestrian batch rendering hook", () => {
  it("keeps red-family tops to a small share of the palette (R7 C6)", () => {
    const hsl = { h: 0, s: 0, l: 0 };
    const reds = PEDESTRIAN_PALETTE.filter((hex) => {
      new Color(hex).getHSL(hsl, SRGBColorSpace);
      return (hsl.h < 0.05 || hsl.h > 0.95) && hsl.s > 0.3;
    });
    expect(PEDESTRIAN_PALETTE.length).toBeGreaterThanOrEqual(12);
    expect(reds.length / PEDESTRIAN_PALETTE.length).toBeLessThanOrEqual(0.15);
  });

  it("builds an original single-draw geometry", () => {
    const geometry = createPedestrianGeometry();
    const position = geometry.getAttribute("position");
    expect(position.count).toBeGreaterThan(0);
    expect(geometry.getIndex()!.count % 3).toBe(0);
    expect(position.count).toBeLessThan(geometry.getIndex()!.count);
    expect(geometry.getAttribute("normal")).toBeDefined();
    const parts = geometry.getAttribute("pedPart");
    // Parts 0…22: every garment, hairstyle and accessory the shader selects.
    expect(new Set(parts.array)).toEqual(new Set(Array.from({ length: 23 }, (_, i) => i)));
    expect(geometry.getAttribute("pedTone").count).toBe(position.count);
    expect(geometry.hasAttribute("color")).toBe(false);
    // A full crowd is drawn at one level of detail.
    expect(geometry.getIndex()!.count / 3).toBeLessThan(5000);
    for (const part of [9, 10, 11]) expect(Array.from(parts.array)).toContain(part);
    expect(Array.from(parts.array).filter((part) => part === 8).length).toBeGreaterThan(10);
    geometry.dispose();
  });

  it("keeps the anatomy anchors the pose shader bends around", () => {
    const geometry = createPedestrianGeometry();
    const position = geometry.getAttribute("position");
    const joints = geometry.getAttribute("pedJoint");
    // Feet rest on the ground plane and the crown stays inside the instance
    // bounding sphere the culling logic assumes. Parts 9…11 (the phone handset)
    // are excluded: they sit near the origin only until the shader re-anchors
    // them to the palm or collapses them out of view.
    const parts = geometry.getAttribute("pedPart");
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < position.count; i++) {
      if (parts.getX(i) >= 9 && parts.getX(i) <= 11) continue;
      minY = Math.min(minY, position.getY(i));
      maxY = Math.max(maxY, position.getY(i));
    }
    expect(minY).toBeGreaterThanOrEqual(-0.001);
    expect(minY).toBeLessThan(0.03);
    expect(maxY).toBeLessThan(1.85);
    // Legs are continuous tubes through the knee band (0.42…0.60, pivot 0.51)
    // and arms through the elbow band (0.99…1.15, pivot 1.07), so a bend never
    // tears the silhouette. Spot-check vertices inside each band per joint.
    let legBand = 0;
    let armBand = 0;
    let legPivot = true;
    let armPivot = true;
    for (let i = 0; i < position.count; i++) {
      const joint = joints.getX(i);
      const pivot = joints.getY(i);
      const y = position.getY(i);
      if (joint === 2) {
        if (Math.abs(pivot - 0.93) > 1e-4) legPivot = false;
        if (y > 0.42 && y < 0.6) legBand++;
      }
      if (joint === 4) {
        if (Math.abs(pivot - 1.42) > 1e-4) armPivot = false;
        if (y > 0.99 && y < 1.15) armBand++;
      }
    }
    expect(legPivot).toBe(true);
    expect(armPivot).toBe(true);
    expect(legBand).toBeGreaterThan(10);
    expect(armBand).toBeGreaterThan(10);
    geometry.dispose();
  });

  it("keeps the phone handset small and near the origin for the grip anchor", () => {
    const geometry = createPedestrianGeometry();
    const position = geometry.getAttribute("position");
    const parts = geometry.getAttribute("pedPart");
    // The shader re-anchors parts 9…11 onto the right palm only while the photo
    // pose is up, so the authored vertices must stay close to the origin or the
    // handset would drift away from the hands.
    let count = 0;
    for (let i = 0; i < position.count; i++) {
      const part = parts.getX(i);
      if (part < 9 || part > 11) continue;
      count++;
      expect(Math.abs(position.getX(i))).toBeLessThan(0.3);
      expect(position.getY(i)).toBeLessThan(0.2);
      expect(Math.abs(position.getZ(i))).toBeLessThan(0.2);
    }
    expect(count).toBeGreaterThan(20);
    geometry.dispose();
  });

  it("uploads one instance per visible agent and hides riders", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 16 });
    const crowd = system.spawnCrowd(10);
    const batch = createPedestrianBatch(system, { capacity: 16 });
    expect(batch.update().instances).toBe(10);
    expect(batch.metrics().drawCalls).toBe(1);
    expect(batch.metrics().triangles).toBe(batch.baseTriangles * 10);
    expect(batch.object3D.count).toBe(10);

    const rider = crowd[0]!;
    system.setRiding(rider.state.id, true);
    expect(batch.update().instances).toBe(9);
    expect(batch.object3D.count).toBe(9);

    batch.setVisible(false);
    expect(batch.update().drawCalls).toBe(0);
    batch.setVisible(true);
    expect(batch.update().instances).toBe(9);
    batch.dispose();
    expect(batch.object3D.parent).toBeNull();
  });

  it("culls beyond the focus distance and respects the capacity", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 20 });
    system.spawnCrowd(12);
    const capped = createPedestrianBatch(system, { capacity: 5 });
    expect(capped.update().instances).toBe(5);
    capped.dispose();
    const culled = createPedestrianBatch(system, { capacity: 20, cullDistance: 12 });
    const firstAgent = [...system.agents()][0]!;
    const focus = firstAgent.state.position;
    const visible = culled.update(focus);
    expect(visible.instances).toBeLessThan(12);
    expect(visible.instances).toBeGreaterThan(0);
    culled.dispose();
  });

  it("keeps visible agents and their simulation when the camera turns", () => {
    const system = createPedestrianSystem({ navData: fixture.navData });
    const front = system.spawn({ id: "front", heading: 0, position: { x: 0, y: 0, z: -8 } });
    const back = system.spawn({ id: "back", heading: 0, position: { x: 0, y: 0, z: 8 } });
    const camera = new PerspectiveCamera(50, 1, 0.1, 30);
    camera.position.y = 1;
    const batch = createPedestrianBatch(system);
    expect(batch.update(undefined, 1 / 60, camera).instances).toBe(1);
    expect(batch.object3D.instanceMatrix.array[14]).toBe(front.state.position.z);
    camera.rotateY(Math.PI);
    expect(batch.update(undefined, 1 / 60, camera).instances).toBe(1);
    expect(batch.object3D.instanceMatrix.array[14]).toBe(back.state.position.z);
    expect(system.population).toBe(2);
    batch.dispose();
  });

  it("updates a walking instance's gait while retaining the same clothes", () => {
    const system = createPedestrianSystem({ navData: fixture.navData });
    const [walker] = system.spawnCrowd(1, { wander: false });
    const batch = createPedestrianBatch(system);
    batch.update();
    const motion = batch.object3D.geometry.attributes.pedMotion!;
    const style = batch.object3D.geometry.attributes.pedStyle!;
    const skin = style.getX(0);
    expect(motion.getY(0)).toBe(0);
    const target = fixture.navData.nodes.find(
      ({ position }) =>
        Math.hypot(position.x - walker!.state.position.x, position.z - walker!.state.position.z) >
        10,
    );
    expect(target).toBeDefined();
    walker!.setDestination(target!.position);
    system.update(0.1);
    batch.update(undefined, 0.1);
    expect(motion.getY(0)).toBeGreaterThan(0);
    expect(style.getX(0)).toBe(skin);
    batch.dispose();
  });
});

it("draws only close walkers into cascades and restores the entire visible batch", () => {
  const system = createPedestrianSystem({ navData: fixture.navData });
  system.spawn({ id: "far", heading: 0, position: { x: 0, y: 0, z: -45 } });
  system.spawn({ id: "close", heading: 0, position: { x: 0, y: 0, z: -10 } });
  let distance = 40;
  const batch = createPedestrianBatch(system, { shadowRange: () => distance });
  const mesh = batch.object3D;
  batch.update({ x: 0, z: 0 });
  expect(mesh.castShadow).toBe(true);
  expect(mesh.count).toBe(2);
  (mesh.onBeforeShadow as () => void)();
  expect(mesh.count).toBe(1);
  (mesh.onAfterShadow as () => void)();
  expect(mesh.count).toBe(2);
  distance = 0;
  batch.update({ x: 0, z: 0 });
  expect(mesh.castShadow).toBe(false);
  batch.dispose();
});

it("gives distant people a simpler figure that bends the same way", () => {
  const near = createPedestrianGeometry("near");
  const far = createPedestrianGeometry("far");
  expect(far.getIndex()!.count).toBeLessThan(near.getIndex()!.count / 4);
  const joints = far.getAttribute("pedJoint");
  const position = far.getAttribute("position");
  let knees = 0,
    elbows = 0;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (joints.getX(i) === 2 && y > 0.42 && y < 0.6) knees++;
    if (joints.getX(i) === 4 && y > 0.99 && y < 1.15) elbows++;
  }
  expect(knees).toBeGreaterThan(5);
  expect(elbows).toBeGreaterThan(5);
  near.dispose();
  far.dispose();

  const system = createPedestrianSystem({ navData: fixture.navData });
  system.spawn({ id: "beyond", heading: 0, position: { x: 0, y: 0, z: -60 } });
  system.spawn({ id: "beside", heading: 0, position: { x: 0, y: 0, z: -8 } });
  const camera = new PerspectiveCamera(50, 1, 0.1, 200);
  camera.position.y = 1;
  const batch = createPedestrianBatch(system, { shadowRange: () => 90 });
  const metrics = batch.update({ x: 0, z: 0 }, 1 / 60, camera);
  const distant = batch.object3D.children[0] as typeof batch.object3D;
  expect(metrics.instances).toBe(2);
  expect(metrics.drawCalls).toBe(2);
  expect(metrics.triangles).toBeLessThan(batch.baseTriangles * 1.3);
  expect([batch.object3D.count, distant.count]).toEqual([1, 1]);
  // Overlays read everyone from the near layer, near first.
  expect(batch.object3D.instanceMatrix.array[14]).toBe(-8);
  expect(batch.object3D.instanceMatrix.array[30]).toBe(-60);
  expect(distant.instanceMatrix.array[14]).toBe(-60);
  // Both layers cast, each from its own prefix.
  (distant.onBeforeShadow as () => void)();
  expect(distant.count).toBe(1);
  // Walking closer hands the person over without losing anyone.
  camera.position.z = -50;
  camera.rotateY(0);
  const next = batch.update({ x: 0, z: 0 }, 1 / 60, camera);
  expect(next.instances).toBe(2);
  batch.dispose();
});
