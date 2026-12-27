import { expect, it } from "vitest";
import type { GameRuntime } from "./runtime";
import { createObstacleBuffer } from "./traffic-obstacles";

it("reuses substep storage without retaining a driver heading, duplicating cars or losing pedestrians", () => {
  const position = { x: 0, y: 0, z: 0 };
  const state = { position, velocity: position, heading: 1.6 };
  const motor = { state, spec: { halfExtents: { x: 1, z: 2 } } };
  const far = { ...motor, state: { ...state, position: { ...position, x: 201 } } };
  const runtime = {
    play: { motor },
    owned: new Map([
      ["car", { handle: motor }],
      ["far", { handle: far }],
    ]),
    player: { state },
  } as unknown as GameRuntime;
  const buffer = createObstacleBuffer();
  buffer.prepare([], [{ state }]);
  const driving = buffer.step(runtime, true, false, position);
  expect(driving.map((o) => o.kind)).toEqual(["pedestrian", "player"]);
  const driver = driving[1];
  expect(driver?.heading).toBe(1.6);
  const walking = buffer.step(runtime, false, true, position);
  expect(walking.map((o) => o.kind)).toEqual(["pedestrian", "player", "parked"]);
  expect(walking[1]).toBe(driver);
  expect(walking[1]?.heading).toBeUndefined();
  expect(walking[2]?.heading).toBe(1.6);
  buffer.prepare([]);
  expect(buffer.step(runtime, false, false, position).map((o) => o.kind)).toEqual(["parked"]);
});
