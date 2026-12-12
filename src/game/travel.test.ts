import { expect, it, vi } from "vitest";
import { createTravel } from "./travel";
import type { GameRuntime } from "./runtime";

it("restores deck contact even where the Almada terrain is less than two metres below", async () => {
  const reset = vi.fn();
  const runtime = {
    streamer: { update: async () => {}, loaded: new Map() },
    terrain: { getHeightAt: () => 69.09 },
    play: {
      vehicle: { state: { driverId: "player" } },
      motor: { spec: { rideHeight: 0.5 }, repair: vi.fn(), reset },
    },
  } as unknown as GameRuntime;
  const { restoreMissionCheckpoint } = createTravel(runtime);
  const position = { x: -3349.55, y: 70.63, z: 3070.15 };
  const frame = { mode: "drive", position, heading: Math.PI } as const;
  expect(await restoreMissionCheckpoint({ ...frame, onDeck: true })).toBe(true);
  expect(reset).toHaveBeenLastCalledWith({ ...position, y: 70.13 }, Math.PI);
  expect(await restoreMissionCheckpoint({ ...frame, onDeck: false })).toBe(true);
  expect(reset).toHaveBeenLastCalledWith({ ...position, y: 69.09 }, Math.PI);
});
