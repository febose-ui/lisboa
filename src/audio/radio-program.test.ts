import { describe, expect, it } from "vitest";
import { RADIO_FORMATS, RADIO_STATION, RadioProgram, audibleNote } from "./radio-program";

describe("Rádio Vaga program", () => {
  it("rotates songs, ads and DJ links contiguously", () => {
    const program = new RadioProgram({ startAt: 100, seed: "rotation" });
    const segments = [...program.segmentsUntil(100, 400)];
    expect(segments.length).toBeGreaterThan(5);
    const kinds = new Set(segments.map((segment) => segment.kind));
    expect(kinds.has("song")).toBe(true);
    expect(kinds.has("ad")).toBe(true);
    expect(kinds.has("dj")).toBe(true);

    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index]!;
      expect(segment.endsAt).toBeGreaterThan(segment.startsAt);
      expect(segment.lines.length).toBeGreaterThan(0);
      expect(segment.lines.join(" ").trim()).not.toBe("");
      if (index > 0) expect(segment.startsAt).toBeCloseTo(segments[index - 1]!.endsAt, 6);
    }
  });

  it("keeps every note inside its segment and inside the synth range", () => {
    const program = new RadioProgram({ startAt: 0, seed: "notes" });
    const segments = [...program.segmentsUntil(0, 500)];
    let total = 0;
    for (const segment of segments) {
      expect(segment.notes.length).toBeGreaterThan(0);
      for (const note of segment.notes) {
        total += 1;
        expect(note.at).toBeGreaterThanOrEqual(segment.startsAt - 1e-6);
        expect(note.at).toBeLessThanOrEqual(segment.endsAt + 1e-6);
        expect(note.midi).toBeGreaterThanOrEqual(24);
        expect(note.midi).toBeLessThanOrEqual(96);
        expect(note.duration).toBeGreaterThan(0);
        expect(note.gain).toBeGreaterThan(0);
        expect(note.gain).toBeLessThanOrEqual(1);
      }
    }
    expect(total).toBeGreaterThan(1000);
    expect(total).toBeLessThan(12000);
  });

  it("is repeatable for the same seed and joins calls without gaps", () => {
    const first = new RadioProgram({ startAt: 0, seed: "same" });
    const second = new RadioProgram({ startAt: 0, seed: "same" });
    expect(first.segmentsUntil(0, 120)).toEqual(second.segmentsUntil(0, 120));

    const program = new RadioProgram({ startAt: 0, seed: "join" });
    const head = [...program.segmentsUntil(0, 90)];
    const tail = [...program.segmentsUntil(90, 90)];
    expect(head.at(-1)?.endsAt).toBeCloseTo(tail[0]?.startsAt ?? -1, 6);
  });

  it("exposes original station metadata and clamps late notes", () => {
    expect(RADIO_STATION.name.length).toBeGreaterThan(0);
    expect(RADIO_STATION.frequencyMhz).toBe(98.6);
    const clamped = audibleNote({ at: 2, midi: 60, duration: 40, voice: "lead", gain: 4 }, 10);
    expect(clamped.at).toBe(10);
    expect(clamped.duration).toBe(8);
    expect(clamped.gain).toBe(1);
  });

  it("plays separate synth, acoustic and club arrangements", () => {
    const [vaga, mirante, linha] = RADIO_FORMATS.map(
      (format) => new RadioProgram({ format }).segmentsUntil(0, 1)[0]!,
    );
    expect(vaga!.notes.some((note) => note.voice === "pad")).toBe(true);
    expect(mirante!.title).toBe("Janela na Mouraria");
    expect(mirante!.notes.every((note) => note.voice === "pluck")).toBe(true);
    const kickInterval = (segment: typeof vaga) =>
      segment!.notes.filter(({ voice }) => voice === "kick")[1]!.at;
    expect(kickInterval(linha)).toBeCloseTo(60 / 126);
    expect(kickInterval(linha)).toBeLessThan(kickInterval(vaga));
  });
});
