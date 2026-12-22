import { afterEach, describe, expect, it } from "vitest";
import { InstancedMesh, Mesh } from "three";
import type { RoadEdge, TerrainSampler, TravelDirection } from "../contracts";
import { createSignalControl } from "./lisbon-signal-control";
import { createSignalTile } from "./lisbon-signals";

const nodes: Record<string, [number, number]> = {
  west: [-60, 0],
  stopWest: [-8, 0],
  middle: [0, 0],
  east: [60, 0],
  north: [0, -60],
  stopNorth: [0, -8],
  stopSouth: [0, 8],
  south: [0, 60],
};

function edge(from: string, to: string, oneway: TravelDirection = "both"): RoadEdge {
  const at = (name: string) => ({ x: nodes[name]![0], y: 0, z: nodes[name]![1] });
  return {
    id: `${from}-${to}`,
    from,
    to,
    points: [at(from), at(to)],
    class: "residential",
    lanes: 2,
    oneway,
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

const roads = [
  edge("west", "stopWest", "forward"),
  edge("stopWest", "middle", "forward"),
  edge("middle", "east"),
  edge("north", "stopNorth"),
  edge("stopNorth", "middle"),
  edge("middle", "stopSouth"),
  edge("stopSouth", "south"),
];
const west = { x: -8, z: 0 };
const north = { x: 0, z: -8 };
const south = { x: 0, z: 8 };
const terrain: TerrainSampler = { getHeightAt: () => 0, raycastGround: () => undefined };

describe("signal control", () => {
  it("gives crossing streets turns and opposite approaches the same one", () => {
    const control = createSignalControl({ "0,0": [west, north, south] });
    control.addTile("0,0", roads);
    const seen = { west: new Set<string>(), north: new Set<string>() };
    for (let time = 0; time < 72; time += 0.25) {
      control.setTime(time);
      const across = control.signalAt(roads[0]!, "forward")!;
      const down = control.signalAt(roads[3]!, "forward")!;
      const up = control.signalAt(roads[6]!, "reverse")!;
      expect(up.aspect).toBe(down.aspect);
      // One street is always held while the other moves.
      expect([across.aspect, down.aspect]).toContain("red");
      expect(across.setbackM).toBe(0);
      // The post shows what the driver is told.
      expect(control.aspectOf(west)).toBe(across.aspect);
      seen.west.add(across.aspect);
      seen.north.add(down.aspect);
    }
    expect(seen.west).toEqual(new Set(["green", "amber", "red"]));
    expect(seen.north).toEqual(new Set(["green", "amber", "red"]));
  });

  it("controls only traffic arriving at the stop line", () => {
    const control = createSignalControl({ "0,0": [west, north] });
    control.addTile("0,0", roads);
    expect(control.signalAt(roads[1]!, "forward")).toBeUndefined();
    expect(control.signalAt(roads[3]!, "reverse")).toBeUndefined();
    expect(control.signalAt(roads[4]!, "reverse")).toBeUndefined();
  });

  it("measures the stop line of a signal part-way along a street", () => {
    const control = createSignalControl({ "0,0": [{ x: -28, z: 0 }] });
    control.addTile("0,0", roads);
    expect(control.signalAt(roads[0]!, "forward")?.setbackM).toBeCloseTo(20);
  });

  it("forgets a tile when it unloads and picks it up again", () => {
    const control = createSignalControl({ "0,0": [west], "1,0": [north] });
    control.addTile("0,0", roads);
    control.addTile("1,0", roads);
    control.removeTile("0,0");
    expect(control.signalAt(roads[0]!, "forward")).toBeUndefined();
    expect(control.signalAt(roads[3]!, "forward")).toBeDefined();
    control.addTile("0,0", roads);
    expect(control.signalAt(roads[0]!, "forward")).toBeDefined();
  });
});

describe("signal tile", () => {
  const made: { dispose(): void }[] = [];
  afterEach(() => made.splice(0).forEach((tile) => tile.dispose()));

  it("lights the lens the control asks for, uploading only on a change", () => {
    let aspect: "red" | "amber" | "green" = "red";
    const tile = createSignalTile([west, north], terrain, roads, undefined, () => aspect)!;
    made.push(tile);
    const lenses = tile.group.getObjectByName("signal-lens") as InstancedMesh;
    expect(lenses).toBeInstanceOf(Mesh);
    const shown = lenses.geometry.getAttribute("signalAspect");
    expect([...shown.array]).toEqual([0, 0]);
    // One vertex set per lens, told apart by height.
    expect(new Set(lenses.geometry.getAttribute("signalLens").array)).toEqual(new Set([0, 1, 2]));
    aspect = "green";
    tile.update();
    expect([...shown.array]).toEqual([2, 2]);
    const { version } = shown as unknown as { version: number };
    tile.update();
    expect((shown as unknown as { version: number }).version).toBe(version);
  });
});
