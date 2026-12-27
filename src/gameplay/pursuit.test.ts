import { describe, expect, it } from "vitest";
import type { TrafficVehicleSnapshot } from "../ai/traffic";
import type { Vec2, Vec3 } from "../contracts";
import { createGarageService } from "./garages";
import { createDistrictHeat } from "./heat";
import { createPoliceResponse, sightRadius } from "./police";
import { createWantedSystem } from "./wanted";

/**
 * Scripted chases (R7 C10): a stretch of city where x < 0 is the Baixa's open
 * grid and x ≥ 0 is Alfama, whose lanes block every line of sight beyond
 * x = 60. Patrols sit in the Baixa.
 */
const districtAt = (point: Vec2) => (point.x < 0 ? "baixa" : "alfama");
const alleys = (origin: Vec3, direction: Vec3, distance: number) => {
  const end = origin.x + direction.x * distance;
  return end > 60 || origin.x > 60 ? 1 : undefined;
};

function patrol(id: string, x: number, z: number): TrafficVehicleSnapshot {
  return {
    id,
    type: "police",
    edgeId: "road",
    direction: "forward",
    lane: 0,
    laneCount: 1,
    distanceM: 0,
    edgeLengthM: 120,
    remainingM: 120,
    targetSpeedMps: 0,
    speedMps: 0,
    position: { x, y: 1, z },
    heading: 0,
    waitReason: "none",
    reaction: "normal",
  };
}

function chase(patrols = [patrol("a", -40, 10), patrol("b", -60, -20), patrol("c", -30, 40)]) {
  const wanted = createWantedSystem();
  const heat = createDistrictHeat(districtAt);
  const traffic = {
    snapshots: patrols,
    dispatchPolice: () => undefined,
    setPoliceOrder: () => undefined,
    releasePolice: () => undefined,
  };
  const police = createPoliceResponse({
    wanted: {
      get wanted() {
        return wanted.state;
      },
      reportCrime: wanted.report,
    },
    traffic,
    probe: alleys,
    civilians: () => [],
    heat,
  });
  type Subject = Parameters<typeof police.update>[1];
  const step = (subject: Subject, seconds: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      const observed = police.update(0.25, subject, () => undefined);
      wanted.step(0.25, observed, heat.tuning(subject.position));
      heat.step(0.25);
    }
  };
  return { wanted, heat, police, step };
}

const car = (x: number, z = 0) => ({
  position: { x, y: 1, z },
  heading: -Math.PI / 2,
  speedMps: 14,
  driving: true,
});

/** Seconds until the heat is gone, stepping the given subject. */
function secondsToClear(run: ReturnType<typeof chase>, subject: ReturnType<typeof car>) {
  let seconds = 0;
  while (run.wanted.state.level > 0 && seconds < 600) {
    run.step(subject, 1);
    seconds++;
  }
  return seconds;
}

describe("scripted pursuit (R7 C10)", () => {
  it("reacts to changes in mission heat between patrol scans", () => {
    const run = chase();
    const tick = () => run.police.update(1 / 60, car(-20), () => undefined);
    expect(tick()).toBe(false);
    run.wanted.report(0.5);
    expect(run.police.state.level).toBe(3);
    expect(tick()).toBe(true);
    expect(run.police.state.units).toHaveLength(3);
    run.wanted.report(0.45);
    expect(run.police.state.level).toBe(5);
    run.wanted.clear();
    expect(run.police.state).toEqual({
      level: 0,
      observed: false,
      search: undefined,
      units: [],
    });
    expect(tick()).toBe(false);
    run.wanted.report(0.1);
    expect(tick()).toBe(true);
    expect(run.police.state.units).toHaveLength(1);
  });

  it("reaches four stars in the Baixa, holds them in sight and escapes through Alfama", () => {
    const run = chase();
    let reports = 0;
    while (run.wanted.state.level < 4 && reports < 10) {
      expect(run.police.report("collision", car(-20).position)).toBe(true);
      reports++;
    }
    expect(run.wanted.state.level).toBeGreaterThanOrEqual(4);
    // The Baixa's presence and growing notoriety get there in three crashes.
    expect(reports).toBeLessThanOrEqual(3);

    // In sight on the open grid: the heat holds and every patrol joins in.
    run.step(car(-20), 20);
    expect(run.wanted.state.level).toBeGreaterThanOrEqual(4);
    expect(run.police.state.observed).toBe(true);
    const modes = run.police.state.units.map(({ mode }) => mode);
    expect(modes.length).toBeGreaterThanOrEqual(3);
    expect(modes).toContain("pursuit");
    expect(modes).toContain("intercept");

    // Into the lanes: out of sight, the patrols search the last known spot.
    run.step(car(90), 1);
    expect(run.police.state.observed).toBe(false);
    expect(run.police.state.units.every(({ mode }) => mode === "search")).toBe(true);
    const seconds = secondsToClear(run, car(90));
    expect(run.wanted.state.level).toBe(0);
    expect(seconds).toBeLessThan(45);
  });

  it("drops the shown level when the heat is cleared on foot (R7 C12 sleep)", () => {
    // No patrol on the streets, so none is ever assigned.
    const run = chase([]);
    run.wanted.report(0.5);
    const walker = {
      position: { x: 400, y: 1, z: 0 },
      heading: 0,
      speedMps: 0,
      driving: false,
      hidden: true,
    };
    run.step(walker, 1);
    expect(run.police.state.level).toBeGreaterThan(0);
    run.wanted.clear();
    run.step(walker, 1);
    expect(run.police.state.level).toBe(0);
    expect(run.police.state.search).toBeUndefined();
  });

  it("loses the police faster in Alfama's alleys than out of sight in the Baixa", () => {
    const heat = (run: ReturnType<typeof chase>, x: number) => {
      run.wanted.report(1);
      run.heat.crime({ x, z: 0 }, 0.34);
    };
    const alfama = chase();
    heat(alfama, 90);
    const baixa = chase();
    heat(baixa, -400);
    // Both out of every patrol's sight; only the district differs.
    const hiddenInBaixa = { ...car(-400), hidden: true };
    const inAlfama = secondsToClear(alfama, car(90));
    const inBaixa = secondsToClear(baixa, hiddenInBaixa);
    expect(inAlfama).toBeLessThan(inBaixa * 0.6);
  });

  it("scales a crime by district presence and remembers repeat trouble", () => {
    const run = chase();
    run.police.report("theft", car(-20).position);
    const baixaHeat = run.wanted.state.heat;
    const quiet = chase();
    // A patrol must witness it, so stand one in the lane first.
    quiet.police.report("theft", { x: -45, y: 1, z: 10 });
    expect(quiet.wanted.state.heat).toBeCloseTo(baixaHeat, 5);
    const first = run.wanted.state.heat;
    run.police.report("theft", car(-20).position);
    expect(run.wanted.state.heat - first).toBeGreaterThan(first);
  });

  it("hides the suspect aboard a tram even in a patrol's line of sight", () => {
    const run = chase();
    run.police.report("collision", car(-20).position);
    run.step(car(-20), 2);
    expect(run.police.state.observed).toBe(true);
    run.step({ ...car(-20), driving: false, speedMps: 0, hidden: true }, 1);
    expect(run.police.state.observed).toBe(false);
  });

  it("lets a walker blend into the street where a runner stands out", () => {
    expect(sightRadius(2, { driving: false, speedMps: 1.4 })).toBeLessThan(40);
    expect(sightRadius(2, { driving: false, speedMps: 5 })).toBeGreaterThan(70);
    const run = chase();
    run.police.report("assault", { x: -42, y: 1, z: 10 });
    const walker = { position: { x: 2, y: 1, z: 10 }, heading: 0, driving: false };
    run.step({ ...walker, speedMps: 1.3 }, 1);
    expect(run.police.state.observed).toBe(false);
    run.step({ ...walker, speedMps: 5.5 }, 1);
    expect(run.police.state.observed).toBe(true);
  });

  it("repaints the car at a garage once the patrols have lost sight", () => {
    const run = chase();
    while (run.wanted.state.level < 4) run.police.report("collision", car(-20).position);
    const service = createGarageService([
      { id: "g", name: "Oficina", door: { x: 95, z: 0 }, heading: 0, costEur: 150 },
    ]);
    const frame = (observed: boolean) => ({
      position: { x: 94, z: 0 },
      driving: true,
      speedMps: 0,
      observed,
      wantedLevel: run.wanted.state.level,
      moneyEur: 400,
    });
    expect(service.update(0.5, frame(true)).kind).toBe("hint");
    run.step({ ...car(94), speedMps: 0 }, 1);
    let event = service.update(0.5, frame(run.police.state.observed));
    for (let i = 0; i < 10 && event.kind === "working"; i++)
      event = service.update(0.5, frame(run.police.state.observed));
    expect(event.kind).toBe("resprayed");
    run.wanted.clear();
    expect(run.wanted.state.level).toBe(0);
  });
});
