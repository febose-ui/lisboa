import { describe, expect, it } from "vitest";
import { createPedestrianBatch, createPedestrianGeometry } from "./batch";
import { createPlazaFixture } from "./fixtures";
import { createPedestrianSystem } from "./system";

const fixture = createPlazaFixture();

describe("pedestrian batch rendering hook", () => {
  it("builds an original single-draw geometry", () => {
    const geometry = createPedestrianGeometry();
    const position = geometry.getAttribute("position");
    expect(position.count).toBeGreaterThan(0);
    expect(position.count % 3).toBe(0);
    expect(geometry.getAttribute("normal")).toBeDefined();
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
