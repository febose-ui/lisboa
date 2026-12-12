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
    expect(Math.max(...Array.from(parts.array))).toBe(13);
    for (const part of [9, 10, 11]) expect(Array.from(parts.array)).toContain(part);
    expect(Array.from(parts.array).filter((part) => part === 8).length).toBeGreaterThan(10);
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
