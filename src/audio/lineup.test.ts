import { expect, it } from "vitest";
import { AmbiencePlanner } from "./ambience-plan";
import { RADIO_STATIONS } from "./radio";
import { RADIO_LINEUP, RadioProgram } from "./radio-program";

it("offers seven different stations with distinct tunings and opening songs", () => {
  expect(RADIO_STATIONS.map((s) => s.name)).toEqual([
    "Rádio Vaga",
    "Rádio Mirante",
    "Linha Noite",
    "Costa Lenta",
    "Pátio",
    "Rádio Fanal",
    "Rádio Tasca",
  ]);
  expect(new Set(RADIO_STATIONS.map((s) => s.id)).size).toBe(7);
  expect(new Set(RADIO_STATIONS.map((s) => s.frequencyMhz)).size).toBe(7);
  const songs = RADIO_LINEUP.map((format) => new RadioProgram({ format }).segmentsUntil(0, 2)[0]!);
  expect(new Set(songs.map((s) => s.title)).size).toBe(7);
  expect(songs.every((s) => s.notes.length > 10)).toBe(true);
});

it("respects district and time even beside a guitar window and a street musician", () => {
  function notes(district: string, timeOfDay: number) {
    return new AmbiencePlanner("district")
      .cues(0, 16, {
        district,
        timeOfDay,
        buskerDistance: 2,
        listener: { x: 530, y: 20, z: -530 },
        shore: null,
        inVehicle: false,
        weather: { kind: "clear", precipitation: 0, cloudCover: 0, fog: 0 },
      })
      .filter((c) => c.kind === "fado-note").length;
  }
  expect(notes("alfama", 23)).toBeGreaterThan(0);
  expect(notes("alfama", 12)).toBe(0);
  expect(notes("baixa", 23)).toBe(0);
});
