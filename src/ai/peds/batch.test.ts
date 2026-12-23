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
    expect(geometry.index!.count % 3).toBe(0);
    expect(geometry.index!.count / 3).toBeLessThan(1000);
    expect(geometry.boundingBox!.min.y).toBe(0);
    expect(geometry.boundingBox!.max.y).toBeCloseTo(1.77, 2);
    expect(geometry.getAttribute("color").count).toBe(position.count);
    expect(geometry.getAttribute("clothing").count).toBe(position.count);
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
});
