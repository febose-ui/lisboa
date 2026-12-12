import { describe, expect, it } from "vitest";
import {
  alfamaWindow,
  ambienceLayerMixes,
  AmbiencePlanner,
  layerMix,
  type AmbienceContext,
} from "./ambience-plan";
import { DISPATCH, dispatchSamples, transmission, type DispatchLine } from "./dispatch";
import { crossfadeGain } from "./radio";
import { RadioProgram, RADIO_FORMATS } from "./radio-program";
import { createMixer, DEFAULT_MIX } from "./mixer";

const base: AmbienceContext = {
  listener: { x: 1400, y: 20, z: -700 },
  inVehicle: false,
  timeOfDay: 15,
  weather: { kind: "clear", fog: 0, precipitation: 0, cloudCover: 0 },
  shore: null,
};

describe("Lisbon district acoustics", () => {
  it("places the window guitar on the same side of the street as the listener turns", () => {
    const lane = { ...base, listener: { x: 530, y: 20, z: -530 } };
    const away = { ...lane, heading: Math.PI };
    const notes = (frame: AmbienceContext) =>
      new AmbiencePlanner("window").cues(0, 12, frame).filter((cue) => cue.kind === "fado-note");
    expect(notes(base)).toHaveLength(0);
    expect(alfamaWindow(lane).gain).toBeGreaterThan(0.9);
    expect(notes(lane).length).toBeGreaterThan(3);
    expect(notes(lane).every((note) => note.pan > 0.8)).toBe(true);
    expect(notes(away).every((note) => note.pan < -0.8)).toBe(true);
    expect(alfamaWindow({ ...lane, listener: { ...lane.listener, y: -320 } }).gain).toBe(0);
  });
  it("brings up market chatter in Baixa and wind near the water", () => {
    const market = ambienceLayerMixes({ ...base, listener: { x: -90, y: 4, z: -310 } });
    const quay = ambienceLayerMixes({ ...base, shore: base.listener });
    const inland = ambienceLayerMixes(base);
    expect(layerMix(market, "crowd")).toBeGreaterThan(layerMix(inland, "crowd") + 0.2);
    expect(layerMix(quay, "wind")).toBeGreaterThan(layerMix(inland, "wind") + 0.2);
  });
});

describe("dispatch", () => {
  it("calls once per pursuit phase, without repeating during cooldown", () => {
    const state = (level: number, evading = false) => ({ level, evading });
    const wanted = [
      state(0),
      state(1),
      state(2),
      state(3),
      state(5),
      state(5),
      state(5, true),
      state(4, true),
      state(4),
      state(0),
    ];
    expect(wanted.slice(1).map((current, i) => transmission(wanted[i]!, current))).toEqual([
      "called",
      undefined,
      "backup",
      "urgent",
      undefined,
      "search",
      undefined,
      "found",
      "clear",
    ]);
  });
  it("has two captions and a finite audible synthetic burst for every line", () => {
    for (const id of Object.keys(DISPATCH) as DispatchLine[]) {
      const samples = dispatchSamples(id);
      expect(DISPATCH[id].en).not.toEqual(DISPATCH[id]["pt-PT"]);
      expect(samples.length).toBeGreaterThan(8000);
      expect(samples.every((n) => Math.abs(n) < 1)).toBe(true);
      expect(samples.some((n) => Math.abs(n) > 0.08)).toBe(true);
    }
  });
});
describe("radio beds and mixer", () => {
  it("adds a slow bell arrangement and a syncopated dance arrangement", () => {
    expect(new Set(RADIO_FORMATS.map((station) => station.id))).toHaveLength(5);
    for (const format of RADIO_FORMATS.slice(3)) {
      const [song] = new RadioProgram({ format }).segmentsUntil(0, 1);
      const voices = new Set(song!.notes.map((note) => note.voice));
      expect(voices.has("bass")).toBe(true);
      expect(voices.has(format.id === "patio" ? "snare" : "bell")).toBe(true);
      expect(song!.notes.every((note) => note.at < song!.endsAt && note.at >= 0)).toBe(true);
    }
  });
  it("keeps the summed power constant while retuning", () => {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      expect(crossfadeGain(t, true) ** 2 + crossfadeGain(t, false) ** 2).toBeCloseTo(1, 6);
    }
  });
  it("applies saved bus levels before unlock then smooths changes independently", () => {
    const context = {
      currentTime: 7,
      createGain: () => ({
        connect() {},
        disconnect() {},
        gain: {
          value: 1,
          setTargetAtTime(next: number, time: number, fade: number) {
            expect(time).toBe(7);
            expect(fade).toBeGreaterThan(0);
            this.value = next;
          },
        },
      }),
    };
    const graph = createMixer(context as unknown as BaseAudioContext, {} as AudioNode, {
      ...DEFAULT_MIX,
      streetVolume: 0.28,
    });
    expect(graph.street.gain.value).toBe(0.28);
    graph.setMix({ ...DEFAULT_MIX, engineVolume: 0, streetVolume: 0.3, dispatchVolume: 2 });
    expect(graph.engine.gain.value).toBe(0);
    expect(graph.street.gain.value).toBe(0.3);
    expect(graph.dispatch.gain.value).toBe(1);
    expect(graph.ambience.gain.value).toBe(1);
    graph.dispose();
  });
});
