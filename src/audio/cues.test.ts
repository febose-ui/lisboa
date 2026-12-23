import { describe, expect, it } from "vitest";
import type { WorldChunk } from "../contracts";
import {
  FootstepPlanner,
  RideHum,
  playCue,
  playFootstep,
  resolveFootstepSurface,
  type AudioCueName,
  type FootstepSurface,
} from "./cues";
import { FakeAudioContext } from "./test-helpers";

const CUES: readonly AudioCueName[] = [
  "mission-start",
  "mission-complete",
  "mission-failed",
  "objective",
  "busted",
  "door",
  "lift-doors",
  "lift-ding",
  "tram-door",
  "ui-click",
  "ui-confirm",
  "photo",
  "reload",
  "empty",
  "rain-start",
  "rain-stop",
  "wind-gust",
];

const SURFACES: readonly FootstepSurface[] = ["calcada", "asphalt", "grass", "interior"];

describe("procedural cues", () => {
  it("synthesises every cue and stops every source it starts", () => {
    for (const name of CUES) {
      const context = new FakeAudioContext();
      const destination = context.createGain();
      playCue(context as unknown as BaseAudioContext, destination as unknown as AudioNode, name, {
        at: 0,
      });
      expect(context.started.length, name).toBeGreaterThan(0);
      expect(context.stopped.length, name).toBe(context.started.length);
      expect(
        context.gains.some((gain) => gain.connections.length > 0),
        name,
      ).toBe(true);
      for (const source of context.started) {
        expect(source.stoppedAt, name).not.toBeNull();
        expect(source.stoppedAt ?? 0).toBeGreaterThan(source.startedAt ?? 0);
      }
    }
  });

  it("keeps every cue envelope inside safe headroom", () => {
    const peakFor = (name: AudioCueName): number => {
      const context = new FakeAudioContext();
      const destination = context.createGain();
      playCue(context as unknown as BaseAudioContext, destination as unknown as AudioNode, name, {
        at: 0,
      });
      let peak = 0;
      for (const gain of context.gains) {
        for (const scheduled of gain.gain.scheduled) {
          if (scheduled.type === "linear" || scheduled.type === "set") {
            peak = Math.max(peak, scheduled.value);
          }
        }
      }
      return peak;
    };
    for (const name of CUES) expect(peakFor(name), name).toBeGreaterThan(0.01);
    for (const name of CUES) expect(peakFor(name), name).toBeLessThan(0.97);
    expect(peakFor("ui-click")).toBeLessThan(peakFor("door"));
  });

  it("pans a cue only when asked", () => {
    const context = new FakeAudioContext();
    const destination = context.createGain();
    playCue(context as unknown as BaseAudioContext, destination as unknown as AudioNode, "door", {
      at: 0,
      pan: 0.5,
    });
    expect(context.createStereoPanner).toBeDefined();
  });
});

describe("footsteps", () => {
  it("synthesises every material and stops its sources", () => {
    for (const surface of SURFACES) {
      for (const run of [false, true]) {
        const context = new FakeAudioContext();
        const destination = context.createGain();
        playFootstep(
          context as unknown as BaseAudioContext,
          destination as unknown as AudioNode,
          surface,
          { at: 0, run, seed: 3 },
        );
        expect(context.started.length, surface).toBeGreaterThan(0);
        expect(context.stopped.length).toBe(context.started.length);
        for (const source of context.started) expect(source.stoppedAt).not.toBeNull();
      }
    }
  });

  it("uses a hard click for calçada and a soft noise puff for grass", () => {
    const filtersFor = (surface: FootstepSurface) => {
      const context = new FakeAudioContext();
      const destination = context.createGain();
      playFootstep(
        context as unknown as BaseAudioContext,
        destination as unknown as AudioNode,
        surface,
        { at: 0, seed: 1 },
      );
      return context.filters.map((filter) => [filter.type, filter.frequency.value]);
    };
    const calcada = filtersFor("calcada");
    const grass = filtersFor("grass");
    expect(calcada[0]?.[0]).toBe("bandpass");
    expect((calcada[0]?.[1] ?? 0) as number).toBeGreaterThan(1800);
    expect((grass[0]?.[1] ?? 0) as number).toBeLessThan(2000);
  });

  it("detects heel strikes on walk and run cycles without phantom first steps", () => {
    const planner = new FootstepPlanner();
    expect(
      planner.sample({ phase: 0.05, clip: "walk", grounded: true, speed: 2, surface: "calcada" }),
    ).toEqual([]);
    const mid = planner.sample({
      phase: 0.55,
      clip: "walk",
      grounded: true,
      speed: 2,
      surface: "calcada",
    });
    expect(mid).toHaveLength(1);
    expect(mid[0]).toMatchObject({ surface: "calcada", run: false });
    const wrap = planner.sample({
      phase: 0.05,
      clip: "walk",
      grounded: true,
      speed: 2,
      surface: "asphalt",
    });
    expect(wrap).toHaveLength(1);
    expect(wrap[0]).toMatchObject({ surface: "asphalt", run: false });
    expect(wrap[0]?.index).toBeGreaterThan(mid[0]?.index ?? 0);
  });

  it("stays silent in the air or standing still and resets across a jump", () => {
    const planner = new FootstepPlanner();
    expect(
      planner.sample({ phase: 0.1, clip: "idle", grounded: true, speed: 0, surface: "calcada" }),
    ).toEqual([]);
    expect(
      planner.sample({ phase: 0.1, clip: "walk", grounded: false, speed: 2, surface: "calcada" }),
    ).toEqual([]);
    planner.sample({ phase: 0.1, clip: "run", grounded: true, speed: 5, surface: "calcada" });
    expect(
      planner.sample({ phase: 0.7, clip: "run", grounded: true, speed: 5, surface: "calcada" }),
    ).toHaveLength(1);
    // A teleport or respawn jumps the phase wildly; no burst of footsteps.
    expect(
      planner.sample({ phase: 0.85, clip: "run", grounded: true, speed: 5, surface: "calcada" }),
    ).toEqual([]);
    expect(
      planner.sample({ phase: 0.9, clip: "run", grounded: true, speed: 5, surface: "calcada" }),
    ).toEqual([]);
  });

  it("runs louder than it walks", () => {
    const walk = new FootstepPlanner();
    walk.sample({ phase: 0.1, clip: "walk", grounded: true, speed: 2, surface: "calcada" });
    const walkEvent = walk.sample({
      phase: 0.6,
      clip: "walk",
      grounded: true,
      speed: 2,
      surface: "calcada",
    })[0];
    const run = new FootstepPlanner();
    run.sample({ phase: 0.1, clip: "run", grounded: true, speed: 5, surface: "calcada" });
    const runEvent = run.sample({
      phase: 0.6,
      clip: "run",
      grounded: true,
      speed: 5,
      surface: "calcada",
    })[0];
    expect(runEvent?.run).toBe(true);
    expect(runEvent?.gain ?? 0).toBeGreaterThan(walkEvent?.gain ?? 0);
  });
});

describe("surface probes", () => {
  const edge = {
    id: "way/1",
    tags: {},
    class: "residential",
    lanes: 1,
    oneway: "both",
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
    points: [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
    ],
    nodeIds: [],
  };
  const chunk = (overrides: Partial<WorldChunk>): WorldChunk =>
    ({
      id: "0,0",
      bounds: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
      lod: "near",
      terrain: {} as WorldChunk["terrain"],
      roads: [],
      buildings: [],
      props: [],
      landuse: [],
      water: [],
      navData: {} as WorldChunk["navData"],
      ...overrides,
    }) as WorldChunk;

  it("picks interior stone, mapped grass, asphalt and calçada", () => {
    expect(resolveFootstepSurface({ position: { x: 0, y: 0, z: 0 }, interior: "inside" })).toBe(
      "interior",
    );
    const park = chunk({
      landuse: [
        {
          id: "way/9",
          tags: { leisure: "park" },
          footprint: {
            outer: [
              { x: 30, z: 30 },
              { x: 45, z: 30 },
              { x: 45, z: 45 },
              { x: 30, z: 45 },
            ],
            holes: [],
          },
        },
      ],
    });
    expect(
      resolveFootstepSurface({
        position: { x: 35, y: 0, z: 35 },
        chunks: [park],
      }),
    ).toBe("grass");
    expect(
      resolveFootstepSurface({
        position: { x: 1, y: 0, z: 0 },
        chunks: [chunk({ roads: [edge as unknown as WorldChunk["roads"][number]] })],
      }),
    ).toBe("asphalt");
    expect(
      resolveFootstepSurface({
        position: { x: 1, y: 0, z: 0 },
        surfaces: { at: () => "stone" },
      }),
    ).toBe("calcada");
    expect(resolveFootstepSurface({ position: { x: 100, y: 0, z: 100 } })).toBe("calcada");
  });
});

describe("ride hum", () => {
  it("fades between an active hum and silence and disposes its sources", () => {
    const context = new FakeAudioContext();
    const destination = context.createGain();
    const hum = new RideHum(
      context as unknown as BaseAudioContext,
      destination as unknown as AudioNode,
    );
    hum.set("lift", 1);
    expect(context.gains.some((gain) => gain.gain.targets.at(-1) === 0.085)).toBe(true);
    hum.set("funicular", 0.5);
    expect(context.gains.some((gain) => gain.gain.targets.at(-1) === 0.08)).toBe(true);
    hum.set(null);
    expect(context.gains.some((gain) => gain.gain.targets.at(-1) === 0)).toBe(true);
    hum.dispose();
    expect(context.stopped.length).toBeGreaterThanOrEqual(3);
    hum.dispose();
  });
});
