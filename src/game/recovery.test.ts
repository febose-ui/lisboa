import { describe, expect, it, vi } from "vitest";
import { createRecovery } from "./recovery";
import type { GameRuntime } from "./runtime";

function quay() {
  const state = { position: { x: 0, y: 1, z: 0 }, heading: 0 };
  const teleport = vi.fn();
  const motion = { grounded: true };
  const play = { travelling: false };
  const height = vi.fn((_x: number, z: number): number | undefined => (z < 10 ? 1 : -1));
  const deckSupport = vi.fn((_x: number, z: number) => (z === 12 ? { height: 0.6 } : undefined));
  const recovery = createRecovery({
    player: { state, teleport },
    spawn: { x: 0, y: 1, z: -5 },
    streamed: true,
    streamer: { loaded: new Map() },
    play,
    walker: { motion },
    terrain: { getHeightAt: height },
    world: {
      environment: {
        state: { waterLevel: 0.35 },
        shoreField: { isWater: (_x: number, z: number) => z >= 10 },
      },
      visitStreetProps: vi.fn(),
    },
    contacts: { deckSupport, overlapsLandmark: () => false },
    flash: vi.fn(),
    tr: (en: string) => en,
  } as unknown as GameRuntime);
  const sample = (z: number, y = 1, grounded = true) => {
    state.position.z = z;
    state.position.y = y;
    state.heading = z / 10;
    motion.grounded = grounded;
    recovery.watchdog(0.5, false);
  };
  return { sample, teleport, play, height };
}

describe("walking recovery beside the Tejo", () => {
  it("keeps a dry approach and heading despite lingering at the edge and jumping", () => {
    const { sample, teleport } = quay();
    for (const z of [1, 4, 6, 9, 9.4, 9.8]) sample(z);
    sample(11, 2, false);
    sample(11, 0.15);
    expect(teleport).not.toHaveBeenCalled();
    sample(11, -1, false);
    expect(teleport).toHaveBeenCalledWith({ x: 0, y: 1, z: 4 }, 0.4);
  });
  it("skips marks if their terrain is no longer loaded", () => {
    const { sample, teleport, height } = quay();
    sample(5);
    sample(9);
    height.mockImplementation((_x, z) => (z === 5 ? undefined : 1));
    sample(10, -1);
    expect(teleport).toHaveBeenCalledWith({ x: 0, y: 1, z: 9 }, 0.9);
  });
  it("recovers onto a still-supported low pontoon rather than the riverbed", () => {
    const { sample, teleport } = quay();
    sample(12, 0.6);
    sample(14, -1);
    expect(teleport).toHaveBeenCalledWith({ x: 0, y: 0.6, z: 12 }, 1.2);
  });
  it("forgets a walking approach on travel even between watchdog ticks", () => {
    const { sample, teleport, play } = quay();
    sample(4);
    play.travelling = true;
    sample(8);
    play.travelling = false;
    sample(9);
    sample(10, -1);
    expect(teleport).toHaveBeenCalledWith({ x: 0, y: 1, z: 9 }, 0.9);
  });
});
