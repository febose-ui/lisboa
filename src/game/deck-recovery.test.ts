import { expect, it, vi } from "vitest";
import { createRecovery } from "./recovery";
import type { GameRuntime } from "./runtime";

it("rights a car on the viaduct it rolled over on, clear of the parapet", () => {
  const reset = vi.fn();
  const position = { x: 4, y: 20.4, z: 0 };
  const motor = {
    id: "car",
    reset,
    spec: { halfExtents: { x: 0.84, y: 0.32, z: 1.86 }, rideHeight: 0.5 },
  };
  const street = { class: "residential", layer: 0, points: [-80, 80].map((z) => ({ x: 0, z })) };
  const bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  const recovery = createRecovery({
    player: { state: { position: { x: 4, y: 20, z: 3 }, heading: 0 } },
    streamer: { loaded: new Map([["0,0", { bounds, roads: [street], buildings: [], water: [] }]]) },
    play: { motor, vehicle: { state: { position, heading: 0 } } },
    terrain: { getHeightAt: () => 2 },
    contacts: {
      deckSupport: (_x: number, _z: number, feet: number, drop: number) =>
        feet + 0.45 >= 20 && feet - drop <= 20 ? { height: 20 } : undefined,
      overlapsLandmark: (at: { x: number }) => at.x > 3.5,
    },
    flash: vi.fn(),
    tr: (en: string) => en,
  } as unknown as GameRuntime);
  recovery.flipCar();
  expect(reset).toHaveBeenLastCalledWith({ x: 2.5, y: 20, z: 0 }, 0);
  position.y = 2.6;
  recovery.flipCar();
  expect(reset.mock.lastCall![0]).toEqual({ x: 0, y: 2, z: 0 });
});
