import { describe, expect, it } from "vitest";
import type { PlayerState } from "../contracts";
import { renderPlayerPose } from "./render-motion";

const before: PlayerState = {
  position: { x: 0, y: 1, z: 0 },
  velocity: { x: 0, y: 0, z: 0 },
  heading: Math.PI - 0.1,
  grounded: true,
  mode: "on-foot",
};

describe("display poses", () => {
  it("blends the walking position and the shortest heading arc between fixed ticks", () => {
    const next = { ...before, position: { x: 0.14, y: 1, z: 0 }, heading: -Math.PI + 0.1 };
    const visible = renderPlayerPose(before, next, 0.5);
    expect(visible.position.x).toBeCloseTo(0.07);
    expect(visible.heading).toBeCloseTo(Math.PI);
  });

  it("snaps to a destination after jumps in world position", () => {
    const after = { ...before, position: { x: 30, y: 4, z: 0 } };
    expect(renderPlayerPose(before, after, 0.3)).toBe(after);
  });
});
