import { describe, expect, it } from "vitest";
import { createPedestrianBatch } from "./batch";
import { FIGURE_BONE, FIGURE_VARIANT, createFigureGeometry, figureLook } from "./figure";
import { createPlazaFixture } from "./fixtures";
import { createPedestrianSystem } from "./system";

const fixture = createPlazaFixture();

describe("pedestrian figure", () => {
  it("is a jointed low-poly body with every bone and optional parts", () => {
    const geometry = createFigureGeometry();
    const rig = geometry.getAttribute("aRig");
    const position = geometry.getAttribute("position");
    expect(rig.count).toBe(position.count);
    const bones = new Set<number>();
    const masks = new Set<number>();
    let top = 0;
    for (let i = 0; i < rig.count; i++) {
      bones.add(rig.getX(i));
      masks.add(rig.getZ(i));
      top = Math.max(top, position.getY(i));
    }
    expect([...bones].sort((a, b) => a - b)).toEqual(Object.values(FIGURE_BONE));
    for (const bit of Object.values(FIGURE_VARIANT)) expect(masks.has(bit)).toBe(true);
    expect(top).toBeGreaterThan(1.7);
    expect(top).toBeLessThan(1.85);
    expect(position.count / 3).toBeLessThan(900);
    geometry.dispose();
  });

  it("dresses people deterministically and with variety", () => {
    expect(figureLook(1234)).toEqual(figureLook(1234));
    const looks = Array.from({ length: 200 }, (_, i) => figureLook(i * 7919 + 13));
    const outfits = new Set(looks.map((look) => `${look.top}-${look.legs}-${look.variant}`));
    expect(outfits.size).toBeGreaterThan(120);
    expect(new Set(looks.map((look) => look.skin)).size).toBeGreaterThanOrEqual(5);
    const skirts = looks.filter((look) => look.variant & FIGURE_VARIANT.skirt).length;
    expect(skirts).toBeGreaterThan(25);
    expect(skirts).toBeLessThan(75);
    for (const look of looks) {
      expect(look.height).toBeGreaterThan(0.85);
      expect(look.height).toBeLessThan(1.08);
    }
  });

  it("advances the gait with speed, runs when fleeing and idles in place", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 8 });
    system.spawnCrowd(6);
    const batch = createPedestrianBatch(system, { capacity: 8 });
    const gait = batch.object3D.geometry.getAttribute("aGait");
    batch.update(undefined, 0);
    const before = Array.from({ length: 6 }, (_, i) => gait.getX(i));
    for (let i = 0; i < 120; i++) {
      system.update(1 / 60);
      batch.update(undefined, 1 / 60);
    }
    const moved = Array.from({ length: 6 }, (_, i) => gait.getX(i) - before[i]!);
    for (const delta of moved) expect(delta).toBeGreaterThan(0);
    const agents = [...system.agents()];
    system.reactTo(agents[0]!.state.position, 50);
    for (let i = 0; i < 20; i++) {
      system.update(1 / 60);
      batch.update(undefined, 1 / 60);
    }
    let running = 0;
    for (let i = 0; i < batch.object3D.count; i++) if (gait.getZ(i) > 0.5) running += 1;
    expect(running).toBeGreaterThan(0);
    batch.dispose();
  });
});

describe("pedestrian knock-down", () => {
  function pair() {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 4 });
    const front = system.spawn({ id: "front", position: { x: 0, y: 0, z: -1 }, heading: 0 });
    const behind = system.spawn({ id: "behind", position: { x: 0, y: 0, z: 1 }, heading: 0 });
    return { system, front, behind };
  }

  it("hits only someone in reach in front of the punch", () => {
    const { system } = pair();
    expect(system.strike({ x: 0, y: 0, z: 0 }, { x: 0, z: -1 }, 1.4)).toBe("front");
    const { system: far } = pair();
    expect(far.strike({ x: 0, y: 0, z: 0 }, { x: 1, z: 0 }, 1.4)).toBeUndefined();
    expect(far.strike({ x: 0, y: 0, z: 3 }, { x: 0, z: -1 }, 1.4)).toBeUndefined();
  });

  it("falls, stays down, gets up and then flees from the attacker", () => {
    const { system, front } = pair();
    system.strike({ x: 0, y: 0, z: 0 }, { x: 0, z: -1 });
    const falling = front as typeof front & { downAmount: number; fallDirection: number };
    const amounts: number[] = [];
    for (let i = 0; i < 60 * 3; i++) {
      system.update(1 / 60);
      amounts.push(falling.downAmount);
      expect(Math.hypot(front.state.velocity.x, front.state.velocity.z)).toBeLessThan(
        i < 150 ? 1e-9 : 10,
      );
    }
    expect(Math.max(...amounts)).toBe(1);
    expect(amounts[5]!).toBeLessThan(1);
    expect(amounts.at(-1)).toBe(0);
    // The attacker stood behind (south of) a north-facing person: they fall forwards.
    expect(falling.fallDirection).toBe(-1);
    expect(front.state.activity).toBe("react");
  });
});
