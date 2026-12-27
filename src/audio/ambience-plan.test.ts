import { describe, expect, it } from "vitest";
import {
  AmbiencePlanner,
  ambienceLayerMixes,
  buskerLevel,
  dayFactor,
  layerMix,
  nightFactor,
} from "./ambience-plan";
import type { AmbienceContext, AmbienceCue } from "./ambience-plan";
import type { WeatherState } from "../contracts";

const clear: WeatherState = { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 };
const rain: WeatherState = { kind: "rain", cloudCover: 0.9, precipitation: 0.8, fog: 0.2 };
const origin = { x: 0, y: 0, z: 0 };

function context(hour: number, weather: WeatherState = clear, inVehicle = false): AmbienceContext {
  return { timeOfDay: hour, weather, inVehicle, listener: origin };
}

function collect(planner: AmbiencePlanner, ctx: AmbienceContext, from = 0, to = 30): AmbienceCue[] {
  return [...planner.cues(from, to - from, ctx)];
}

describe("ambience layer mix", () => {
  it("keeps every layer inside the gain range", () => {
    const mixes = ambienceLayerMixes(context(12));
    expect(mixes.map((mix) => mix.id)).toEqual([
      "river",
      "street",
      "traffic",
      "crowd",
      "gulls",
      "rain",
      "wind",
      "fado",
    ]);
    for (const mix of mixes) {
      expect(mix.gain).toBeGreaterThanOrEqual(0);
      expect(mix.gain).toBeLessThanOrEqual(1);
    }
  });

  it("follows the hour curve and weather", () => {
    expect(dayFactor(12)).toBeCloseTo(1);
    expect(dayFactor(3)).toBe(0);
    expect(nightFactor(23)).toBeCloseTo(1);
    expect(nightFactor(12)).toBe(0);

    const noon = ambienceLayerMixes(context(12));
    const night = ambienceLayerMixes(context(23));
    expect(layerMix(noon, "gulls")).toBeGreaterThan(0.5);
    expect(layerMix(night, "gulls")).toBe(0);
    expect(layerMix(night, "fado")).toBeGreaterThan(0.5);
    expect(layerMix(noon, "fado")).toBe(0);

    const wet = ambienceLayerMixes(context(12, rain));
    expect(layerMix(wet, "rain")).toBeGreaterThan(0.5);
    expect(layerMix(ambienceLayerMixes(context(12)), "rain")).toBe(0);
    expect(layerMix(wet, "gulls")).toBeLessThan(layerMix(noon, "gulls"));
  });

  it("ducks the outdoor bed inside a car", () => {
    const outside = layerMix(ambienceLayerMixes(context(18, clear, false)), "crowd");
    const inside = layerMix(ambienceLayerMixes(context(18, clear, true)), "crowd");
    expect(inside).toBeLessThan(outside);
  });

  it("keeps river wash and gull cues near water and follows street demand", () => {
    const inland = { ...context(13), shore: null, crowdDensity: 0.3 };
    const quays = { ...context(13), shore: { x: 25, y: 1, z: 0 }, crowdDensity: 1.4 };
    const inlandMix = ambienceLayerMixes(inland);
    const quaysMix = ambienceLayerMixes(quays);
    expect(layerMix(inlandMix, "river")).toBe(0);
    expect(layerMix(quaysMix, "river")).toBeGreaterThan(0.3);
    expect(layerMix(quaysMix, "crowd")).toBeGreaterThan(layerMix(inlandMix, "crowd"));
    expect(collect(new AmbiencePlanner("shore"), inland).some(({ kind }) => kind === "gull")).toBe(
      false,
    );
    expect(collect(new AmbiencePlanner("shore"), quays).some(({ kind }) => kind === "gull")).toBe(
      true,
    );
  });
});

describe("ambience cue scheduler", () => {
  it("emits gulls by day and fado only at night", () => {
    const dayCues = collect(new AmbiencePlanner("day"), context(12), 0, 25);
    const nightCues = collect(new AmbiencePlanner("night"), context(23), 0, 12);

    expect(dayCues.some((cue) => cue.kind === "gull")).toBe(true);
    expect(dayCues.some((cue) => cue.kind === "fado-note")).toBe(false);
    expect(nightCues.some((cue) => cue.kind === "fado-note")).toBe(true);
    expect(nightCues.some((cue) => cue.kind === "gull")).toBe(false);
  });

  it("is deterministic for a seed and monotonically sorted", () => {
    const first = new AmbiencePlanner("repeat");
    const second = new AmbiencePlanner("repeat");
    const ctx = context(19);
    const a = [...collect(first, ctx, 0, 12), ...collect(first, ctx, 12, 24)];
    const b = [...collect(second, ctx, 0, 12), ...collect(second, ctx, 12, 24)];
    expect(a).toEqual(b);
    for (let index = 1; index < a.length; index += 1) {
      expect(a[index]!.at).toBeGreaterThanOrEqual(a[index - 1]!.at);
    }
  });

  it("keeps schedules bounded, with sane gain and distance fields", () => {
    const planner = new AmbiencePlanner("bounds");
    const cues = collect(new AmbiencePlanner("bounds"), context(23, rain), 0, 60);
    expect(cues.length).toBeGreaterThan(0);
    expect(cues.length).toBeLessThanOrEqual(48);
    for (const cue of cues) {
      expect(cue.at).toBeGreaterThanOrEqual(0);
      expect(cue.gain).toBeGreaterThan(0);
      expect(cue.gain).toBeLessThanOrEqual(1);
      expect(cue.pan).toBeGreaterThanOrEqual(-1);
      expect(cue.pan).toBeLessThanOrEqual(1);
      expect(cue.distance).toBeGreaterThan(0);
      expect(cue.duration).toBeGreaterThan(0);
    }
    // The second planner starts at the same seed and same call, so it matches.
    expect(collect(planner, context(23, rain), 0, 60)).toEqual(cues);
  });

  it("recovers after a long frame gap instead of replaying old cues", () => {
    const planner = new AmbiencePlanner("gap");
    collect(planner, context(12), 0, 2);
    const cues = planner.cues(600, 1, context(12));
    for (const cue of cues) expect(cue.at).toBeGreaterThan(599);
  });
});

describe("street musicians in the ambience (R7 C9)", () => {
  it("plays the guitar by day only near a musician, louder when closer", () => {
    const noon = context(13);
    expect(layerMix(ambienceLayerMixes(noon), "fado")).toBe(0);
    const near = layerMix(ambienceLayerMixes({ ...noon, buskerDistance: 6 }), "fado");
    const far = layerMix(ambienceLayerMixes({ ...noon, buskerDistance: 30 }), "fado");
    expect(near).toBeGreaterThan(0.6);
    expect(far).toBeGreaterThan(0.03);
    expect(far).toBeLessThan(near);
    expect(buskerLevel(80)).toBe(0);
    const cues = collect(new AmbiencePlanner(4), { ...noon, buskerDistance: 8 }, 0, 20);
    const notes = cues.filter((cue) => cue.kind === "fado-note" && cue.variant === "melody");
    expect(notes.length).toBeGreaterThan(4);
    expect(notes.some((cue) => cue.distance === 8)).toBe(true);
  });
});
