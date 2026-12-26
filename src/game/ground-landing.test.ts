import { Box3, BoxGeometry, InstancedMesh, Matrix4, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { groundLanding, groundObstacles, overlapsProp } from "./ground-landing";
import { createStreetPhysics } from "../stubs/lisbon-motion";
import { initRapier } from "../vehicles/test-support";
import type { GameRuntime } from "./runtime";

const car = { x: 1, y: 0.9, z: 2 };
const base = { x: 0, y: 0, z: 0 };

describe("vehicle and walker landing clearance", () => {
  let rapier: typeof import("@dimforge/rapier3d");
  beforeAll(async () => {
    rapier = (await initRapier()) as unknown as typeof rapier;
  });
  it("checks a yawed car against low furniture and ignores an overhead sign", () => {
    const post = new Box3(new Vector3(1.7, 0, -0.2), new Vector3(1.9, 1, 0.2));
    expect(overlapsProp(base, 0, car, post)).toBe(false);
    expect(overlapsProp(base, Math.PI / 2, car, post)).toBe(true);
    post.translate(new Vector3(0, 4, 0));
    expect(overlapsProp(base, Math.PI / 2, car, post)).toBe(false);
  });
  it("keeps arrivals clear of a stopped tram before its collider streams in", () => {
    const runtime = {
      streamer: { loaded: new Map() },
      terrain: { getHeightAt: () => 55 },
      play: {},
      transit: {
        streetVehicles: (visible: boolean) =>
          visible
            ? []
            : [{ position: base, heading: Math.PI / 2, halfLength: 4.3, halfWidth: 1.12 }],
        funicularVehicles: () => [],
      },
    } as unknown as GameRuntime;
    const safe = groundLanding(runtime, { x: 0, z: -1.2 }, Math.PI / 2, false)!;
    expect(safe.snapped).toBe(true);
    expect(Math.abs(safe.position.z)).toBeGreaterThan(1.58);
    expect(groundLanding(runtime, { x: 0, z: -2 }, 0, false)?.snapped).toBe(false);
  });
  it("allows clearance beneath the canopy but rejects the trunk, respecting parent transforms and inactive slots", () => {
    const trees = new InstancedMesh(new BoxGeometry(10, 12, 10), undefined, 2);
    trees.name = "vegetation:jacaranda";
    trees.count = 1;
    trees.position.x = 8;
    trees.setMatrixAt(0, new Matrix4().makeTranslation(-8, 0, 0));
    const boxes = groundObstacles((visit) => visit(trees), base);
    expect(boxes).toHaveLength(1);
    expect(overlapsProp(base, 0, car, boxes[0]!)).toBe(true);
    expect(overlapsProp({ ...base, x: 2 }, 0, car, boxes[0]!)).toBe(false);
    trees.geometry.dispose();
    trees.dispose();
  });
  it("aligns a hatchback on the narrow Martim repaint lane without fitting a bus through the walls", () => {
    const bay = { x: 56.82874, z: -800.69603 };
    const centre = { x: 59.56952, z: -799.95178 };
    const yaw = -0.265154;
    function local(side: number, along: number) {
      return {
        x: centre.x + Math.cos(yaw) * side + Math.sin(yaw) * along,
        z: centre.z - Math.sin(yaw) * side + Math.cos(yaw) * along,
      };
    }
    const buildings = [-1, 1].map((side) => ({
      tags: {},
      footprint: {
        holes: [],
        outer: [
          local(side * 1.25, -10),
          local(side * 6, -10),
          local(side * 6, 10),
          local(side * 1.25, 10),
        ],
      },
    }));
    const chunk = {
      bounds: { minX: 0, maxX: 100, minZ: -900, maxZ: -700 },
      buildings,
      roads: [{ class: "residential", layer: 0, points: [local(0, 20), local(0, -20)] }],
    };
    const runtime = {
      streamer: { loaded: new Map([["martim", chunk]]) },
      terrain: { getHeightAt: () => 22 },
      play: {},
    } as unknown as GameRuntime;
    const hatch = groundLanding(runtime, bay, yaw, true, undefined, { x: 0.84, y: 0.32, z: 1.86 })!;
    expect(hatch.position.x).toBeCloseTo(centre.x, 2);
    expect(hatch.position.z).toBeCloseTo(centre.z, 2);
    expect(Math.hypot(hatch.position.x - bay.x, hatch.position.z - bay.z)).toBeLessThan(5);
    const bus = groundLanding(runtime, bay, yaw, true, undefined, { x: 1.25, y: 0.75, z: 6 })!;
    expect(Math.hypot(bus.position.x - bay.x, bus.position.z - bay.z)).toBeGreaterThan(5);
  });
  it("lands on the highest overlapping ferry deck before the first physics step", () => {
    const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
    const contacts = createStreetPhysics(rapier, physics);
    const decks = [1.18, 1.21].map((y) => new BoxGeometry(8, 0.1, 20).translate(0, y - 0.05, 0));
    try {
      contacts.addStatic(
        "pier",
        decks.map((geometry) => ({ geometry, kind: "deck" })),
      );
      const runtime = {
        streamer: { loaded: new Map() },
        terrain: { getHeightAt: (x: number) => (x === 0 ? -2.064 : -0.652) },
        contacts,
        play: {},
      } as unknown as GameRuntime;
      expect(groundLanding(runtime, base, 0, false)?.position.y).toBeCloseTo(1.21);
      expect(groundLanding(runtime, { x: 1, z: 0 }, 0, false)?.position.y).toBeCloseTo(1.21);
      expect(contacts.deckSupport(5, 0, 1.2)).toBeUndefined();
      contacts.removeStatic("pier");
      expect(contacts.deckSupport(0, 0, 1.2)).toBeUndefined();
    } finally {
      physics.free();
      decks.forEach((deck) => deck.dispose());
    }
  });
  it("tests freshly streamed viewpoint walls before the physics step, then tries an open road", () => {
    const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
    const contacts = createStreetPhysics(rapier, physics);
    const bench = new BoxGeometry(1.8, 0.97, 0.52).translate(0, 0.485, 1.2);
    const deck = new BoxGeometry(20, 0.1, 20).translate(0, 0.1, 0);
    const obstacle = new InstancedMesh(new BoxGeometry(0.8, 2, 0.8), undefined, 1);
    obstacle.setMatrixAt(0, new Matrix4().makeTranslation(6, 1, 0));
    const runtime = {
      streamer: {
        loaded: new Map([
          [
            "0,0",
            {
              bounds: { minX: -20, minZ: -20, maxX: 20, maxZ: 20 },
              buildings: [],
              roads: [
                {
                  class: "residential",
                  layer: 0,
                  points: [
                    { x: 6, z: 10 },
                    { x: 6, z: -10 },
                  ],
                },
              ],
            },
          ],
        ]),
      },
      world: {
        visitStreetProps: (_eye: unknown, _centre: unknown, visit: (mesh: InstancedMesh) => void) =>
          visit(obstacle),
      },
      contacts,
      terrain: { getHeightAt: () => 0 },
      play: { motor: { spec: { halfExtents: car } } },
    } as unknown as GameRuntime;
    try {
      contacts.addStatic("miradouro", [
        { geometry: bench, kind: "wall" },
        { geometry: deck, kind: "deck" },
      ]);
      expect(contacts.overlapsLandmark(base, 0, car)).toBe(true);
      const safe = groundLanding(runtime, base, 0, true)!;
      expect(safe.snapped).toBe(true);
      expect(safe.position.x).toBe(6);
      expect(Math.abs(safe.position.z)).toBeGreaterThan(3);
      expect(contacts.overlapsLandmark(safe.position, safe.heading, car)).toBe(false);
      expect(groundLanding(runtime, base, 0, false)?.snapped).toBe(false);
      contacts.removeStatic("miradouro");
      expect(groundLanding(runtime, base, 0, true)?.snapped).toBe(false);
      // A walker can stand alongside the door, but not inside the bonnet.
      expect(groundLanding(runtime, base, 0, true, { x: 2.6, z: 0 })?.snapped).toBe(false);
      expect(groundLanding(runtime, base, 0, true, { x: 0, z: 2.6 })?.snapped).toBe(true);
    } finally {
      physics.free();
      bench.dispose();
      deck.dispose();
      obstacle.geometry.dispose();
      obstacle.dispose();
    }
  });
});
