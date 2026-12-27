import { describe, expect, it } from "vitest";
import { createPedestrianSystem } from "../ai/peds";
import { createTramPassengers } from "./lisbon-passengers";

describe("28E passengers", () => {
  it("boards at a stop and preserves a passenger across streamed crowds", () => {
    const origin = { x: 3.4, y: 1, z: 0 };
    const destination = { x: 3.4, y: 1, z: -145 };
    const first = createPedestrianSystem({
      navData: { nodes: [{ id: "origin", position: origin }], links: [] },
    });
    const next = createPedestrianSystem({
      navData: { nodes: [{ id: "destination", position: destination }], links: [] },
    });
    const commuter = first.spawn({ id: "commuter", position: origin, heading: 1.8 });
    const service = createTramPassengers();
    const tram = { id: "28e-2", position: { x: 0, y: 1, z: 0 }, heading: 0, halfWidth: 1 };
    service.update([{ ...tram, station: "first" }], [first]);
    expect(commuter.state.activity).toBe("ride");
    expect(service.state.active).toEqual([{ tramId: tram.id, pedestrianId: "commuter" }]);
    // Even a tram without a current service update must release its source.
    service.update([], []);
    service.update([{ ...tram, position: { x: 0, y: 1, z: -75 } }], []);
    expect(service.state.active).toHaveLength(1);
    // The streamer can evict and clear the whole source before the next stop.
    expect(first.get("commuter")).toBeUndefined();
    first.clear();
    service.update([{ ...tram, position: { x: 0, y: 1, z: -80 }, station: "unloaded" }], []);
    expect(service.state).toMatchObject({ boardings: 1, alightings: 0 });
    expect(service.state.active).toHaveLength(1);
    service.update([{ ...tram, position: { x: 0, y: 1, z: -145 }, station: "next" }], [next]);
    expect(first.get("commuter")).toBeUndefined();
    expect(next.get("commuter")?.state.position).toEqual(destination);
    expect(next.get("commuter")?.state.heading).toBeCloseTo(1.8);
    expect(service.state).toMatchObject({ active: [], boardings: 1, alightings: 1 });
  });
});
