import { describe, expect, it } from "vitest";
import { createPedestrianSystem } from "./system";

describe("pedestrian crossings", () => {
  it("waits at a closed kerb then finishes crossing after the phase changes", () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 6, y: 0, z: 0 };
    let open = false;
    const crowd = createPedestrianSystem({
      navData: {
        nodes: [
          { id: "a", position: a },
          { id: "b", position: b },
        ],
        links: [{ from: "a", to: "b", crossing: true }],
      },
      canCross: () => open,
    });
    const walker = crowd.spawn({ id: "guest", position: a, heading: 0 });
    walker.setDestination(b);
    crowd.update(1.0);
    expect(walker.state.position).toEqual(a);
    expect([...crowd.crossers()]).toHaveLength(0);
    open = true;
    crowd.update(0.5);
    expect(walker.state.position.x).toBeGreaterThan(0.5);
    expect([...crowd.crossers()]).toHaveLength(1);
    open = false;
    crowd.update(4);
    expect(walker.state.position).toEqual(b);
    expect([...crowd.crossers()]).toHaveLength(0);
  });
});
