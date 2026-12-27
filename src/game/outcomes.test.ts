import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Vec3 } from "../contracts";
import { nearestFacility } from "../gameplay/consequences";
import { createMissionBriefs } from "../gameplay/fixtures";
import { createGameplaySystem } from "../gameplay/runtime";
import { createEventBus } from "../stubs/core";
import { createOutcomes } from "./outcomes";
import type { GameRuntime } from "./runtime";

vi.mock("./ground-landing", () => ({
  groundLanding: (_runtime: unknown, { x, z }: Vec3) => ({
    position: { x, y: 0, z },
    heading: 0,
    snapped: false,
  }),
}));

const element = () => {
  const parts = new Map<string, { textContent: string }>();
  return {
    dataset: {} as Record<string, string>,
    hidden: false,
    setAttribute: () => undefined,
    append: () => undefined,
    querySelector(name: string) {
      if (!parts.has(name)) parts.set(name, { textContent: "" });
      return parts.get(name);
    },
  };
};

function setup(moneyEur: number, driving: boolean) {
  const system = createGameplaySystem({
    missions: createMissionBriefs().map(({ mission }) => mission),
  });
  system.addMoney(moneyEur);
  system.startById("taxi-cais-chiado");
  system.reportCrime(0.3);
  const vehicle = {
    state: {
      id: "car",
      driverId: driving ? "player" : null,
      position: { x: 5, y: 0, z: 5 },
      integrity: 0.4,
    },
    exit: vi.fn(() => (vehicle.state.driverId = null)),
  };
  const events = createEventBus();
  const teleport = vi.fn();
  const runtime = {
    play: { vehicle, motor: { id: "car", state: vehicle.state, setInputs: vi.fn() } },
    events,
    tr: (en: string) => en,
    flash: vi.fn(),
    game: element(),
    player: { state: { position: { x: 0, y: 0, z: 0 } }, teleport },
    streamer: { update: vi.fn(() => Promise.resolve()) },
    missions: {
      get snapshot() {
        return system.snapshot;
      },
      injure: (amount: number) => system.damage(amount),
      failActive: () => system.fail(),
      clearWanted: () => system.clearWanted(),
      revive: () => system.heal(100),
      charge: (amount: number) => system.addMoney(-amount),
    },
  };
  const outcomes = createOutcomes(runtime as unknown as GameRuntime);
  return { system, outcomes, runtime, teleport, events, vehicle };
}

describe("arrest and injury during a mission", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: element });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  for (const kind of ["detained", "hospital"] as const)
    for (const driving of [false, true])
      it(`${kind} ${driving ? "at the wheel" : "on foot"} fails it, charges once and lets the player go`, async () => {
        const { system, outcomes, runtime, teleport, vehicle } = setup(1000, driving);
        const checkpoint = system.serializeSave();
        if (kind === "hospital") runtime.missions.injure(100);
        const first = outcomes.resolveOutcome(kind);
        expect(outcomes.pending).toBe(true);
        await Promise.all([first, outcomes.resolveOutcome(kind)]);

        const { mission, health, wanted, moneyEur } = system.snapshot;
        expect(mission.status).toBe("failed");
        expect(health).toBe(100);
        expect(wanted.level).toBe(0);
        expect(moneyEur).toBe(kind === "detained" ? 900 : 850);
        expect(outcomes.pending).toBe(false);
        expect(vehicle.exit).toHaveBeenCalledTimes(driving ? 1 : 0);
        const { x, z } = nearestFacility(kind, { x: 0, z: 0 }).position;
        expect(teleport).toHaveBeenCalledExactlyOnceWith({ x, y: 0, z }, 0);

        expect(system.retry(checkpoint)).toBe(true);
        expect(system.snapshot.mission.status).toBe("active");
        expect(system.snapshot.moneyEur).toBe(moneyEur);
        expect(system.snapshot.health).toBe(100);
      });

  it("a crash hurts the driver only in their own car", () => {
    const { system, events, vehicle } = setup(0, true);
    events.emit("vehicle:impact", { vehicleId: "another", severity: 1 } as never);
    expect(system.snapshot.health).toBe(100);
    events.emit("vehicle:impact", { vehicleId: "car", severity: 1 } as never);
    const hurt = system.snapshot.health;
    expect(hurt).toBeLessThan(100);
    vehicle.state.driverId = null;
    events.emit("vehicle:impact", { vehicleId: "car", severity: 1 } as never);
    expect(system.snapshot.health).toBe(hurt);
  });
});
