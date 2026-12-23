import { describe, expect, it } from "vitest";
import {
  precipitationOf,
  AmbiencePlanner,
  ambienceLayerMixes,
  dayFactor,
  fadoFactor,
  layerMix,
  nightFactor,
} from "./ambience-plan";
import type { AmbienceContext, AmbienceCue } from "./ambience-plan";
import type { WeatherState } from "../contracts";
import { districtAt } from "../world/districts";

const clear: WeatherState = { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 };
const rain: WeatherState = { kind: "rain", cloudCover: 0.9, precipitation: 0.8, fog: 0.2 };
const origin = { x: 0, y: 0, z: 0 };
const ALFAMA = { x: 565, z: -430 };
const BAIXA = { x: -87, z: -320 };

function context(
  hour: number,
  weather: WeatherState = clear,
  inVehicle = false,
  district = "alfama",
): AmbienceContext {
  return { timeOfDay: hour, weather, inVehicle, listener: origin, district };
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

  it("plays fado only in Alfama at night", () => {
    expect(fadoFactor(23, "alfama")).toBeCloseTo(1);
    expect(fadoFactor(12, "alfama")).toBe(0);
    expect(fadoFactor(23, "baixa")).toBe(0);
    expect(fadoFactor(23, "mouraria")).toBe(0);

    const alfama = districtAt(ALFAMA).id;
    const baixa = districtAt(BAIXA).id;
    expect(alfama).toBe("alfama");
    expect(baixa).toBe("baixa");
    expect(layerMix(ambienceLayerMixes(context(23, clear, false, alfama)), "fado")).toBeGreaterThan(
      0.5,
    );
    expect(layerMix(ambienceLayerMixes(context(23, clear, false, baixa)), "fado")).toBe(0);
    expect(layerMix(ambienceLayerMixes(context(12, clear, false, alfama)), "fado")).toBe(0);
  });
});

describe("ambience cue scheduler", () => {
  it("emits gulls by day and fado only in Alfama at night", () => {
    const dayCues = collect(new AmbiencePlanner("day"), context(12), 0, 25);
    const nightCues = collect(new AmbiencePlanner("night"), context(23), 0, 12);
    const baixaCues = collect(
      new AmbiencePlanner("baixa"),
      context(23, clear, false, "baixa"),
      0,
      12,
    );

    expect(dayCues.some((cue) => cue.kind === "gull")).toBe(true);
    expect(dayCues.some((cue) => cue.kind === "fado-note")).toBe(false);
    expect(nightCues.some((cue) => cue.kind === "fado-note")).toBe(true);
    expect(nightCues.some((cue) => cue.kind === "gull")).toBe(false);
    expect(baixaCues.some((cue) => cue.kind === "fado-note")).toBe(false);

    const fadoVariants = new Set(
      nightCues.filter((cue) => cue.kind === "fado-note").map((cue) => cue.variant),
    );
    expect(fadoVariants.has("melody")).toBe(true);
    expect(fadoVariants.has("bass")).toBe(true);
    expect(fadoVariants.has("guitar")).toBe(true);
    for (const cue of nightCues.filter((item) => item.kind === "fado-note")) {
      expect(cue.midi).toBeGreaterThanOrEqual(24);
      expect(cue.midi).toBeLessThanOrEqual(96);
    }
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

  it("treats the Rain preset with zero precipitation as wet", () => {
    const preset: WeatherState = { kind: "rain", cloudCover: 0.93, precipitation: 0, fog: 0.3 };
    expect(precipitationOf(preset)).toBeCloseTo(0.78);
    expect(layerMix(ambienceLayerMixes(context(12, preset)), "rain")).toBeGreaterThan(0.4);
    expect(precipitationOf({ ...preset, kind: "fog", precipitation: 0 })).toBe(0);
  });

  it("does not burst overdue cues after a 10 second stall", () => {
    const planner = new AmbiencePlanner("stall");
    collect(planner, context(23, clear, false, "alfama"), 0, 2);
    const cues = planner.cues(10, 1, context(23, clear, false, "alfama"));
    expect(cues.length).toBeLessThan(6);
    for (const cue of cues) expect(cue.at).toBeGreaterThan(10);
  });

  it("recovers after a long frame gap instead of replaying old cues", () => {
    const planner = new AmbiencePlanner("gap");
    collect(planner, context(12), 0, 2);
    const cues = planner.cues(600, 1, context(12));
    for (const cue of cues) expect(cue.at).toBeGreaterThan(599);
  });
});
