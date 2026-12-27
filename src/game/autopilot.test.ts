import { expect, it } from "vitest";
import { createDriveRig, initRapier, NEUTRAL, stepRig } from "../vehicles/test-support";
import { autopilotCommand } from "./autopilot";

it("keeps driving along a sparse final street even after passing its midpoint", () => {
  const path = [
    { x: 0, z: 0 },
    { x: 0, z: -28 },
    { x: 0, z: -70 },
  ];
  const pilot = { path, index: 0, offset: 1.2, speed: 16 };
  for (const z of [-25, -40, -51]) {
    const command = autopilotCommand(pilot, { position: { x: 1.2, z }, heading: 0, speedMps: 5 });
    expect(command.throttle).toBeGreaterThan(0);
    expect(command.brake).toBe(false);
    expect(command.steer).toBeCloseTo(0);
  }
});

it("follows the current leg through a crossing rather than jumping ahead", () => {
  const pilot = {
    path: [
      { x: 0, z: 0 },
      { x: 0, z: -60 },
      { x: 30, z: -60 },
      { x: 30, z: -30 },
      { x: 0, z: -30 },
      { x: -30, z: -30 },
    ],
    index: 0,
    offset: 0,
    speed: 16,
  };
  const command = autopilotCommand(pilot, { position: { x: 0, z: -30 }, heading: 0, speedMps: 14 });
  expect(pilot.index).toBeLessThan(2);
  expect(command.steer).toBeCloseTo(0);
});

it.each([1, 6])(
  "rounds a square corner and stops in lane at %i physics steps per input",
  async (interval) => {
    const rig = createDriveRig(await initRapier(), {
      spawn: { id: "driver", type: "hatchback", position: { x: 1.2, y: 0, z: 0 }, heading: 0 },
    });
    const pilot = {
      path: [
        { x: 0, z: 0 },
        { x: 0, z: -70 },
        { x: 0, z: -70 },
        { x: 9, z: -70 },
        { x: 64, z: -70 },
      ],
      index: 0,
      offset: 1.2,
      speed: 16,
    };
    try {
      rig.vehicle.enter("player");
      let worst = 0;
      for (let step = 0; step < 20 * 60; step += interval) {
        const state = rig.vehicle.state;
        const { x, z } = state.position;
        worst = Math.max(worst, Math.min(Math.abs(x - 1.2), Math.abs(z + 68.8)));
        const { throttle, steer, brake } = autopilotCommand(pilot, state);
        stepRig(rig, interval, { ...NEUTRAL, throttle, steering: steer, brake: brake ? 1 : 0 });
      }
      const { position, speedMps } = rig.vehicle.state;
      expect(worst).toBeLessThan(3);
      expect(Math.hypot(position.x - 64, position.z + 68.8)).toBeLessThan(2);
      expect(Math.abs(speedMps)).toBeLessThan(0.1);
      expect(pilot.index).toBe(4);
    } finally {
      rig.dispose();
    }
  },
);
