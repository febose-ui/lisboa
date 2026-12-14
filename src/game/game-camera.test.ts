import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { stepCriticalSpring } from "./camera-spring";
import { chasePitch, frameTightCorner, restChasePitch } from "./game-camera";

describe("chase camera at a wall", () => {
  const base = new Vector3(0, 40, 0);
  it.each([1, 1.38, 1.86, 2, 2.6, 6])("keeps the normal view for half-length %s", (halfLength) => {
    const eye = new Vector3(0, 44, 7.1 + (halfLength - 1.86) * 1.85);
    const original = eye.clone();
    expect(frameTightCorner(eye, base, halfLength)).toBe(0);
    expect(eye).toEqual(original);
  });

  it("keeps a hatchback's lower rear edge visible through the Bica approach", () => {
    const camera = new PerspectiveCamera(54, 16 / 9, 0.08, 1200);
    const bumper = new Vector3(0.73, 40.22, 1.96);
    for (let d = 1.45; d < 7.1; d += 0.1) {
      camera.position.set(0, 41.55 + (d * 2.55) / 7.1, d);
      const blend = frameTightCorner(camera.position, base, 1.86);
      camera.lookAt(new Vector3(0, 41.4, -2).lerp(new Vector3(0, 40.58, 0), blend));
      camera.updateMatrixWorld();
      const p = bumper.clone().project(camera);
      expect(Math.abs(p.z)).toBeLessThan(1);
      expect(p.y).toBeGreaterThan(-0.96);
    }
  });
});

describe("chase camera pitch", () => {
  it("measures the look pitch from eye to aim", () => {
    expect(chasePitch({ x: 0, y: 4.1, z: 9.1 }, { x: 0, y: 1.4, z: 0 })).toBeCloseTo(
      Math.atan2(-2.7, 9.1),
    );
    expect(chasePitch({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 4 })).toBe(0);
  });

  it("holds the horizon when speed changes stretch the boom", () => {
    // The lagging eye sits 2v/ω behind its goal: braking from 14 to 8 m/s on a
    // descent shortens the boom by about 1.7 m. A raw look-at tilts with it; the
    // spring-held pitch only follows the rig's ideal angle.
    const rawPitch = (lag: number) =>
      chasePitch({ x: 0, y: 4.1, z: 9.1 + lag }, { x: 0, y: 1.4, z: 0 });
    const ideal = chasePitch({ x: 0, y: 4.1, z: 9.1 }, { x: 0, y: 1.4, z: 0 });
    const held = { value: ideal, velocity: 0 };
    let rawSwing = 0;
    let heldSwing = 0;
    for (let i = 0; i < 180; i++) {
      const speed = i < 60 ? 14 : i < 90 ? 14 - ((i - 60) / 30) * 6 : 8;
      stepCriticalSpring(held, ideal, 3.5, 1 / 60);
      rawSwing = Math.max(rawSwing, Math.abs(rawPitch((2 * speed) / 7) - rawPitch(4)));
      heldSwing = Math.max(heldSwing, Math.abs(held.value - ideal));
    }
    expect(rawSwing).toBeGreaterThan(0.02);
    expect(heldSwing).toBeLessThan(1e-9);
  });

  it("rests on the rig's eye-to-aim angle for any vehicle length and orbit", () => {
    expect(restChasePitch(0, 0, 0)).toBeCloseTo(
      chasePitch({ x: 0, y: 4.1, z: 9.1 }, { x: 0, y: 1.4, z: 0 }),
    );
    // A longer van sits further back and higher; orbiting up looks down more.
    expect(restChasePitch(0.6, 0.4, 0)).toBeCloseTo(-Math.atan2(2.7 + 0.4 * 0.64, 9.1 + 1.11));
    expect(restChasePitch(0, 0, 0.3)).toBeLessThan(restChasePitch(0, 0, 0));
  });
});
