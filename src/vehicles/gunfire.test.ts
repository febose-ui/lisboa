import { Mesh, Ray, Vector3, type BufferAttribute } from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import art from "../art/gunfire.json";
import { artGeometry } from "../art/mesh";
import type { VehicleType } from "../contracts";
import { bulletWear, overEngine } from "./gunfire";
import { VEHICLE_TYPES, vehicleSpec } from "./specs";
import { NEUTRAL, createDriveRig, initRapier, stepRig, type DriveRig } from "./test-support";
import { createVehicleVisual, type VehicleVisual, type VehicleVisualOptions } from "./visual";
import type { VehicleHandle } from "./vehicle";

const visuals: VehicleVisual[] = [];
afterEach(() => {
  for (const visual of visuals.splice(0)) visual.dispose();
});

function car(type: VehicleType = "hatchback", options: VehicleVisualOptions = {}) {
  const visual = createVehicleVisual(type, options);
  // Off the origin and turned, so a missed transform cannot pass.
  visual.group.position.set(40, 3, -25);
  visual.group.rotation.set(0.06, 0.8, -0.04);
  visual.group.updateMatrixWorld(true);
  visuals.push(visual);
  return visual;
}
/** A shot through two chassis-space points. */
function shot(visual: VehicleVisual, from: readonly number[], to: readonly number[]) {
  const origin = new Vector3(...from).applyMatrix4(visual.group.matrixWorld);
  const direction = new Vector3(...to).applyMatrix4(visual.group.matrixWorld).sub(origin);
  return visual.strike(new Ray(origin, direction.normalize()), 60);
}
const marksOf = (visual: VehicleVisual) =>
  visual.group.getObjectByName("vehicle:bullet-marks") as Mesh | undefined;

const PRIVATE = { privateCompact: true } as const;

describe("where a bullet meets a car", () => {
  it("meets the glass above the physics box, the panels, the bonnet, lamps and tyres", () => {
    for (const options of [PRIVATE, { appearanceId: "a" }]) {
      const visual = car("hatchback", options);
      const spec = vehicleSpec("hatchback");
      const pane = shot(visual, [5, 0.55, -0.2], [0.6, 0.55, -0.2])!;
      expect(pane.part).toBe("glass");
      expect(pane.local.y).toBeGreaterThan(spec.halfExtents.y);
      expect(pane.distance).toBeCloseTo(5 - pane.local.x, 2);
      const door = shot(visual, [5, 0, 0.1], [0.6, 0, 0.1])!;
      expect(door.part).toBe("body");
      expect(
        door.normal.dot(new Vector3(1, 0, 0).transformDirection(visual.group.matrixWorld)),
      ).toBeGreaterThan(0.8);
      expect(shot(visual, [0, 3, -1.35], [0, 0, -1.35])!.part).toBe("engine");
      expect(shot(visual, [-0.55, -0.02, -6], [-0.55, -0.02, 0])!.part).toBe("lamp");
      const hub = spec.wheels[1]!.y - spec.suspension.restLength;
      const tyre = shot(visual, [5, hub - 0.27, -1.2], [0, hub - 0.27, -1.2])!;
      expect(tyre).toMatchObject({ part: "tyre", wheel: 1 });
      expect(shot(visual, [5, 3, 0], [-5, 3, 0])).toBeUndefined();
    }
  });

  it("ignores cars beyond the range and gives aiming a cheap box distance", () => {
    const visual = car();
    const origin = new Vector3(0, 0, -30).applyMatrix4(visual.group.matrixWorld);
    const ray = new Ray(origin, new Vector3(0, 0, 1).transformDirection(visual.group.matrixWorld));
    expect(visual.strike(ray, 20)).toBeUndefined();
    expect(visual.boxDistance(ray, 20)).toBeUndefined();
    const exact = visual.strike(ray, 40)!.distance;
    expect(visual.boxDistance(ray, 40)).toBeLessThanOrEqual(exact);
    expect(visual.boxDistance(ray, 40)).toBeGreaterThan(exact - 0.5);
  });

  it("finds every type of vehicle, with a rider who takes no harm", () => {
    for (const type of VEHICLE_TYPES) {
      const visual = car(type, { rider: { jacket: 0x112233, helmet: 0x445566 } });
      expect(shot(visual, [0, 0.1, -14], [0, 0.1, 0]), type).toBeDefined();
    }
    const scooter = car("motorbike", { rider: { jacket: 0x112233, helmet: 0x445566 } });
    const hit = [0.6, 0.7, 0.8, 0.9, 1]
      .map((y) => shot(scooter, [4, y, 0.2], [0, y, 0.2]))
      .find((strike) => strike?.part === "rider")!;
    expect(scooter.bulletHit(hit)).toBe("none");
    expect(bulletWear("rider", 0.02)).toBe(0);
  });
});

describe("what a bullet leaves", () => {
  it("shatters a side window once and lets the next shot through the opening", () => {
    const visual = car("hatchback", PRIVATE);
    const through = [
      [5, 0.55, -0.2],
      [-0.2, 0.55, -0.2],
    ] as const;
    const first = shot(visual, ...through)!;
    expect(visual.bulletHit(first)).toBe("shatter");
    expect(visual.bulletDamage).toMatchObject({ broken: 1 });
    const second = shot(visual, ...through);
    expect(second?.distance ?? Infinity).toBeGreaterThan(first.distance + 0.3);
    // Only that pane is gone.
    expect(shot(visual, [5, 0.55, 0.7], [0, 0.55, 0.7])!.part).toBe("glass");
  });

  it("stars the windscreen, which caves in only after several hits", () => {
    const visual = car("hatchback", PRIVATE);
    const results = [];
    for (const x of [-0.4, -0.25, -0.1, 0.05, 0.2, 0.35]) {
      const hit = shot(visual, [x, 2.6, -4], [x, 0.6, -0.5])!;
      expect(hit.part).toBe("glass");
      results.push(visual.bulletHit(hit));
    }
    expect(results).toEqual(["crack", "crack", "crack", "crack", "crack", "shatter"]);
    // Its stars go with it.
    expect(visual.bulletDamage).toEqual({ marks: 0, broken: 1, cracked: 0 });
  });

  it("never drops a coach's wrap-around glazing", () => {
    const visual = car("bus");
    let hits = 0;
    for (let z = -4; z < 4; z += 0.25) {
      const hit = shot(visual, [-8, 1, z], [0, 1, z])!;
      if (hit.part !== "glass") continue; // A pillar.
      hits++;
      expect(visual.bulletHit(hit)).toBe("crack");
    }
    expect(hits).toBeGreaterThan(12);
  });

  it("puts out one lamp and leaves its shell in place", () => {
    const visual = car("hatchback", PRIVATE);
    const at = [
      [-0.6, -0.03, -6],
      [-0.6, -0.03, 0],
    ] as const;
    expect(visual.bulletHit(shot(visual, ...at)!)).toBe("lamp");
    expect(visual.beamStrength).toBe(0.5);
    const dark = visual.group.getObjectByName("vehicle:broken-lamp") as Mesh;
    expect(dark.geometry.index!.count).toBeGreaterThan(0);
    expect(shot(visual, [0.6, -0.03, -6], [0.6, -0.03, 0])!.part).toBe("lamp");
    expect(shot(visual, ...at)!.mesh).toBe(dark);
    visual.bulletHit(shot(visual, [0.6, -0.03, -6], [0.6, -0.03, 0])!);
    expect(visual.beamStrength).toBe(0);
  });

  it("lays marks on the surface and keeps a bounded number", () => {
    const visual = car("hatchback", PRIVATE);
    for (let i = 0; i < 40; i++) {
      const z = -0.5 + i * 0.02;
      const hit = shot(visual, [5, 0, z], [0, 0, z])!;
      expect(visual.bulletHit(hit)).toBe("mark");
      const position = marksOf(visual)!.geometry.getAttribute("position");
      const slot = position.count / 24;
      const vertex = new Vector3();
      let drawn = 0;
      for (let k = (i % 24) * slot; k < ((i % 24) + 1) * slot; k++) {
        vertex.fromBufferAttribute(position as BufferAttribute, k);
        if (vertex.lengthSq() === 0) continue;
        drawn++;
        expect(vertex.distanceTo(hit.local)).toBeLessThan(0.09);
      }
      expect(drawn).toBeGreaterThan(100);
    }
    expect(visual.bulletDamage.marks).toBe(24);
    expect(marksOf(visual)!.geometry.getAttribute("position").count / 3).toBeLessThan(24 * 100);
  });

  it("carries marks with a crumpled panel and clears everything on repair", () => {
    const visual = car("hatchback", PRIVATE);
    const nose = [
      [0.2, -0.1, -6],
      [0.2, -0.1, 0],
    ] as const;
    const hit = shot(visual, ...nose)!;
    visual.bulletHit(hit);
    visual.bulletHit(shot(visual, [5, 0.55, -0.2], [0, 0.55, -0.2])!);
    const fake = {
      dents: { front: 1, rear: 0, left: 0, right: 0 },
      flats: [true, false, false, false],
      repairs: 0,
      state: { integrity: 0.7 },
    };
    const update = () => visual.updateDamage(fake as unknown as VehicleHandle, 1 / 60);
    update();
    expect(visual.wheels[0]!.spin.scale.x).toBeGreaterThan(1);
    const centre = marksOf(visual)!.geometry.boundingSphere;
    expect(centre).not.toBeNull();
    const crushed = shot(visual, ...nose)!;
    expect(crushed.distance).toBeGreaterThan(hit.distance + 0.15);
    const position = marksOf(visual)!.geometry.getAttribute("position");
    const vertex = new Vector3().fromBufferAttribute(position as BufferAttribute, 0);
    expect(vertex.z).toBeGreaterThan(hit.local.z + 0.15);
    // Vertex normals survive for the panes left off the index.
    visual.group.traverse((object) => {
      if (!(object instanceof Mesh) || !object.geometry.index) return;
      const normal = object.geometry.getAttribute("normal");
      for (let i = 0; i < normal.count; i++)
        expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeGreaterThan(0.9);
    });
    Object.assign(fake, {
      dents: { front: 0, rear: 0, left: 0, right: 0 },
      flats: [false, false, false, false],
      repairs: 1,
    });
    update();
    expect(visual.bulletDamage).toEqual({ marks: 0, broken: 0, cracked: 0 });
    expect(visual.wheels[0]!.spin.scale.x).toBe(1);
    expect(shot(visual, [5, 0.55, -0.2], [0, 0.55, -0.2])!.part).toBe("glass");
  });

  it("ships small outward-facing marks", () => {
    for (const key of ["metal", "glass", "stone"]) {
      const geometry = artGeometry(art, key);
      expect(geometry.index!.count / 3).toBeLessThan(100);
      const normal = geometry.getAttribute("normal");
      let up = 0;
      for (let i = 0; i < normal.count; i++) up += normal.getY(i);
      expect(up / normal.count, key).toBeGreaterThan(0.4);
    }
  });
});

describe("the engine bay", () => {
  it("sits where each type carries its engine", () => {
    const at = (type: VehicleType, y: number, z: number) => overEngine(vehicleSpec(type), { y, z });
    expect(at("hatchback", 0.2, -1.4)).toBe(true);
    expect(at("hatchback", 0.2, 1.4)).toBe(false);
    expect(at("hatchback", 0.7, -0.9)).toBe(false);
    expect(at("bus", 0, 5.4)).toBe(true);
    expect(at("bus", 0, -5.4)).toBe(false);
    expect(at("tuktuk", 0, vehicleSpec("tuktuk").halfExtents.z * 0.9)).toBe(true);
    expect(bulletWear("engine", 0.02)).toBeGreaterThan(bulletWear("body", 0.02) * 3);
  });
});

describe("driving on a burst tyre", () => {
  let physics: Awaited<ReturnType<typeof initRapier>>;
  const rigs: DriveRig[] = [];
  beforeAll(async () => {
    physics = await initRapier();
  });
  afterEach(() => {
    for (const rig of rigs.splice(0)) rig.dispose();
  });
  function drive(...flats: number[]) {
    const rig = createDriveRig(physics);
    rigs.push(rig);
    rig.vehicle.enter("player");
    stepRig(rig, 90);
    for (const index of flats) expect(rig.vehicle.burstTyre(index)).toBe(true);
    stepRig(rig, 90);
    return rig;
  }

  it("drops that corner and stays on its wheels", () => {
    const level = drive().vehicle.pose;
    const { vehicle } = drive(0);
    expect(vehicle.flats).toEqual([true, false, false, false]);
    expect(vehicle.burstTyre(0)).toBe(false);
    expect(vehicle.burstTyre(9)).toBe(false);
    expect(vehicle.pose.position.y).toBeLessThan(level.position.y - 0.01);
    expect(vehicle.pose.right.y).toBeGreaterThan(level.right.y + 0.01);
    expect(vehicle.pose.wheels.every((wheel) => wheel.contact)).toBe(true);
  });

  it("pulls to the flat side, slows the car and still moves", () => {
    const run = (...flats: number[]) => {
      const rig = drive(...flats);
      const { x } = rig.vehicle.state.position;
      stepRig(rig, 300, { ...NEUTRAL, throttle: 0.6 });
      return { speed: rig.vehicle.state.speedMps, aside: rig.vehicle.state.position.x - x };
    };
    const sound = run();
    const left = run(0);
    const all = run(0, 1, 2, 3);
    expect(Math.abs(sound.aside)).toBeLessThan(0.2);
    expect(left.aside).toBeLessThan(-0.5);
    expect(left.speed).toBeLessThan(sound.speed);
    expect(all.speed).toBeLessThan(left.speed);
    expect(all.speed).toBeGreaterThan(3);
  });

  it("is put right by a repair", () => {
    const { vehicle } = drive(0, 3);
    const rig = rigs.at(-1)!;
    const before = vehicle.repairs;
    vehicle.repair();
    stepRig(rig, 90);
    expect(vehicle.repairs).toBe(before + 1);
    expect(vehicle.flats).toEqual([false, false, false, false]);
    expect(Math.abs(vehicle.pose.right.y)).toBeLessThan(0.005);
  });
});
