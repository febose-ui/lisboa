import { describe, expect, it } from "vitest";
import {
  RADIO_STATION,
  RADIO_STATIONS,
  RadioProgram,
  audibleNote,
  radioStationConfig,
} from "./radio-program";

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
});

describe("three-station radio lineup", () => {
  it("defines three distinct original stations with their own copy", () => {
    expect(RADIO_STATIONS).toHaveLength(3);
    expect(RADIO_STATIONS.map((station) => station.meta.id)).toEqual(["vaga", "fanal", "tasca"]);
    expect(new Set(RADIO_STATIONS.map((station) => station.meta.name)).size).toBe(3);
    expect(new Set(RADIO_STATIONS.map((station) => station.meta.frequencyMhz)).size).toBe(3);
    expect(radioStationConfig("fanal").meta.name).toBe("Rádio Fanal");
    expect(radioStationConfig("missing").meta.id).toBe("vaga");
    for (const station of RADIO_STATIONS) {
      expect(station.meta.tagline.length).toBeGreaterThan(0);
      expect(station.songs.length).toBeGreaterThanOrEqual(5);
      expect(station.ads.length).toBeGreaterThanOrEqual(4);
      expect(station.djLines.length).toBeGreaterThanOrEqual(4);
      expect(station.djNames.length).toBeGreaterThanOrEqual(2);
      expect(new Set(station.ads.map((ad) => ad.title)).size).toBe(station.ads.length);
      for (const ad of station.ads) {
        expect(ad.lines.length).toBeGreaterThan(0);
        expect(ad.lines.join(" ").trim().length).toBeGreaterThan(20);
      }
    }
    const adTitles = new Set(
      RADIO_STATIONS.flatMap((station) => station.ads.map((ad) => ad.title)),
    );
    expect(adTitles.size).toBe(
      RADIO_STATIONS.reduce((sum, station) => sum + station.ads.length, 0),
    );
  });

  it("rotates each station with its own ads, DJ lines and musical style", () => {
    const expectedVoices: Record<string, { present: string[]; absent: string[] }> = {
      vaga: { present: ["pad", "lead", "kick", "snare", "hat"], absent: ["pluck", "brass"] },
      fanal: {
        present: ["pluck", "lead", "bass", "pad"],
        absent: ["kick", "snare", "hat", "brass"],
      },
      tasca: { present: ["brass", "kick", "snare", "hat", "bass"], absent: ["pluck"] },
    };
    for (const station of RADIO_STATIONS) {
      const program = new RadioProgram({ station, startAt: 0, seed: `lineup-${station.meta.id}` });
      const segments = [...program.segmentsUntil(0, 360)];
      expect(segments.length).toBeGreaterThan(2);
      const kinds = new Set(segments.map((segment) => segment.kind));
      expect(kinds.has("song")).toBe(true);
      expect(kinds.has("ad")).toBe(true);
      expect(kinds.has("dj")).toBe(true);

      const adTitles = new Set(station.ads.map((ad) => ad.title));
      const djLines = new Set(station.djLines);
      const voices = new Set<string>();
      let notes = 0;
      for (let index = 0; index < segments.length; index += 1) {
        const segment = segments[index]!;
        expect(segment.id.startsWith(`${station.meta.id}:`)).toBe(true);
        expect(segment.endsAt).toBeGreaterThan(segment.startsAt);
        expect(segment.notes.length).toBeGreaterThan(0);
        if (index > 0) expect(segment.startsAt).toBeCloseTo(segments[index - 1]!.endsAt, 6);
        if (segment.kind === "ad") {
          expect(adTitles.has(segment.title)).toBe(true);
        } else if (segment.kind === "dj") {
          expect(station.djNames).toContain(segment.host);
          expect(segment.lines.every((line) => djLines.has(line))).toBe(true);
        } else {
          expect(segment.lines[0]).toContain(station.meta.name);
        }
        for (const note of segment.notes) {
          notes += 1;
          voices.add(note.voice);
          expect(note.at).toBeGreaterThanOrEqual(segment.startsAt - 1e-6);
          expect(note.at).toBeLessThanOrEqual(segment.endsAt + 1e-6);
          expect(note.midi).toBeGreaterThanOrEqual(24);
          expect(note.midi).toBeLessThanOrEqual(96);
          expect(note.duration).toBeGreaterThan(0);
          expect(note.gain).toBeGreaterThan(0);
          expect(note.gain).toBeLessThanOrEqual(1);
        }
      }
      expect(notes).toBeGreaterThan(200);
      const style = expectedVoices[station.meta.id] ?? { present: [], absent: [] };
      for (const voice of style.present) expect(voices.has(voice)).toBe(true);
      for (const voice of style.absent) expect(voices.has(voice)).toBe(false);
    }
  });

  it("stays deterministic per station seed and within note budgets", () => {
    for (const station of RADIO_STATIONS) {
      const a = new RadioProgram({ station, startAt: 0, seed: "same" });
      const b = new RadioProgram({ station, startAt: 0, seed: "same" });
      const segments = [...a.segmentsUntil(0, 500)];
      expect(segments).toEqual([...b.segmentsUntil(0, 500)]);
      const total = segments.reduce((sum, segment) => sum + segment.notes.length, 0);
      expect(total).toBeGreaterThan(500);
      expect(total).toBeLessThan(20000);
    }
  });
});

describe("radio program polish", () => {
  it("sorts every segment's notes so no opening notes are skipped", () => {
    for (const station of RADIO_STATIONS) {
      const program = new RadioProgram({ station, startAt: 0, seed: `sort-${station.meta.id}` });
      for (const segment of program.segmentsUntil(0, 420)) {
        for (let index = 1; index < segment.notes.length; index += 1) {
          expect(segment.notes[index]!.at).toBeGreaterThanOrEqual(segment.notes[index - 1]!.at);
        }
      }
    }
  });

  it("draws ads without replacement until the station's list is exhausted", () => {
    for (const station of RADIO_STATIONS) {
      const program = new RadioProgram({ station, startAt: 0, seed: `ads-${station.meta.id}` });
      const segments = program.segmentsUntil(0, 1200);
      const ads = segments
        .filter((segment) => segment.kind === "ad")
        .map((segment) => segment.title);
      expect(ads.length).toBeGreaterThanOrEqual(station.ads.length);
      expect(new Set(ads.slice(0, station.ads.length)).size).toBe(station.ads.length);
    }
  });

  it("resumes from a saved rotation", () => {
    const station = RADIO_STATIONS[0]!;
    const first = new RadioProgram({ station, startAt: 0, seed: "resume" });
    const head = [...first.segmentsUntil(0, 120)];
    const rotation = first.rotation;
    const second = new RadioProgram({ station, startAt: 120, seed: "resume", rotation });
    const next = [...second.segmentsUntil(120, 60)];
    expect(rotation.songIndex).toBeGreaterThan(0);
    expect(next[0]?.kind).toBe(head.at(-1)?.kind === "dj" ? "song" : next[0]?.kind);
    expect(next[0]?.startsAt).toBeCloseTo(120, 6);
    expect(next[0]?.notes.every((note) => note.at >= 120 - 1e-6)).toBe(true);
  });
});
