import { describe, expect, it } from "vitest";
import { Siren, pursuitSirenLevel } from "../../audio/siren";
import { FakeAudioContext } from "../../audio/test-helpers";
import { blocksFastTravel, createWantedSystem } from "../../gameplay/wanted";
import { createTrafficFixture } from "../traffic/fixtures";
import { createPursuit, type PursuitTarget } from "../traffic/pursuit";
import { createFootPolice } from "./foot";

const DT = 1 / 60;
const PEDESTRIAN_HIT_HEAT = 0.45;
const still = (x: number, z: number): PursuitTarget => ({
  position: { x, y: 0, z },
  velocity: { x: 0, z: 0 },
  onFoot: true,
});

describe("wanted escalation with on-foot officers", () => {
  it("gives a pedestrian hit three stars and locks fast travel", () => {
    const wanted = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    expect(wanted.state.level).toBe(0);
    expect(blocksFastTravel(wanted.state)).toBe(false);
    const state = wanted.report(PEDESTRIAN_HIT_HEAT);
    expect(state).toMatchObject({
      level: 3,
      pursuit: true,
      evading: false,
      incidents: 1,
    });
    expect(blocksFastTravel(state)).toBe(true);
  });

  it("holds heat while sighted, clears on arrest and evades to zero after cool-off", () => {
    const wanted = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    wanted.report(PEDESTRIAN_HIT_HEAT);
    wanted.step(10);
    expect(wanted.state.heat).toBeCloseTo(PEDESTRIAN_HIT_HEAT);
    wanted.spotted();
    expect(wanted.state.secondsSinceCrime).toBe(0);
    wanted.step(13.9);
    expect(wanted.state.evading).toBe(false);
    expect(wanted.state.heat).toBeCloseTo(PEDESTRIAN_HIT_HEAT);
    wanted.step(0.2);
    expect(wanted.state.evading).toBe(true);
    expect(wanted.state.heat).toBeLessThan(PEDESTRIAN_HIT_HEAT);

    wanted.clear();
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(blocksFastTravel(wanted.state)).toBe(false);

    wanted.report(0.22);
    expect(wanted.state).toMatchObject({ level: 2, pursuit: true });
    for (let second = 0; second < 40; second += 1) wanted.step(1);
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(blocksFastTravel(wanted.state)).toBe(false);
  });

  it("responds with patrol cars, deploys officers, arrests and opens the siren", () => {
    const { graph, vehicles } = createTrafficFixture("grid", { hour: 8 });
    const pursuit = createPursuit({ graph, vehicles, seed: 5 });
    const foot = createFootPolice();
    const wanted = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    wanted.report(PEDESTRIAN_HIT_HEAT);
    const target = still(30, 180);
    let spawned = 0;
    let officers = 0;
    let siren = 0;
    let arrestedAt = -1;
    for (let step = 0; step < 60 / DT; step += 1) {
      const units = Math.min(4, wanted.state.level);
      const patrol = pursuit.update(DT, target, units, []);
      const footState = foot.update(DT, patrol, units, target);
      spawned = Math.max(spawned, patrol.units.length);
      officers = Math.max(officers, footState.officers.length);
      if (patrol.sighted || footState.sighted) wanted.spotted();
      siren = Math.max(
        siren,
        pursuitSirenLevel(target.position, wanted.state.level, [
          ...patrol.units,
          ...footState.officers,
        ]),
      );
      if (footState.officers.length > 0 && footState.arrest >= 1) {
        wanted.clear();
        arrestedAt = step * DT;
        break;
      }
      wanted.step(DT);
    }
    expect(spawned).toBeGreaterThan(0);
    expect(officers).toBeGreaterThan(0);
    expect(arrestedAt).toBeGreaterThanOrEqual(0);
    expect(siren).toBeGreaterThan(0);
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(blocksFastTravel(wanted.state)).toBe(false);
  });

  it("opens the siren tone for an officer standing near the listener", () => {
    const fake = new FakeAudioContext();
    const siren = new Siren(
      fake as unknown as AudioContext,
      fake.destination as unknown as AudioNode,
    );
    const level = pursuitSirenLevel({ x: 0, y: 0, z: 0 }, 2, [{ position: { x: 4, y: 0, z: 0 } }]);
    expect(level).toBeGreaterThan(0);
    siren.set(level);
    expect(fake.gains.some((gain) => (gain.gain.targets.at(-1) ?? 0) > 0)).toBe(true);
    expect(fake.oscillators.some((tone) => tone.frequency.value === 510)).toBe(true);
    siren.dispose();
  });
});
