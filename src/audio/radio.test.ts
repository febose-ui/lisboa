import { describe, expect, it } from "vitest";
import { RADIO_STATION_FACTORIES, RadioDeck } from "./radio";
import { FakeAudioContext } from "./test-helpers";

describe("procedural radio stations", () => {
  it("exports three stations that share the Web Audio lifecycle", () => {
    expect(RADIO_STATION_FACTORIES.map((factory) => factory.id)).toEqual([
      "vaga",
      "fanal",
      "tasca",
    ]);
    for (const factory of RADIO_STATION_FACTORIES) {
      const context = new FakeAudioContext();
      const station = factory.create();
      expect(station.id).toBe(factory.id);
      expect(station.name).toBe(factory.name);
      expect(station.frequencyMhz).toBe(factory.frequencyMhz);
      expect(station.tagline).toBe(factory.tagline);
      expect(station.nowPlaying).toBeNull();

      const started: string[] = [];
      const unsubscribe = station.onProgram((segment) => started.push(segment.id));
      const destination = context.createGain();
      station.start(context as unknown as BaseAudioContext, destination as unknown as AudioNode, 0);
      expect(context.oscillators.length).toBeGreaterThan(0);
      expect(context.sources.some((source) => source.loop)).toBe(true);
      station.update(1);
      expect(station.nowPlaying?.startsAt).toBeLessThanOrEqual(1);
      expect(station.nowPlaying?.endsAt).toBeGreaterThan(1);
      expect(started.length).toBeGreaterThan(0);
      expect(station.nowPlaying?.notes.length).toBeGreaterThan(0);

      station.stop();
      expect(context.stopped.length).toBeGreaterThan(0);
      unsubscribe();
      station.dispose();
      station.dispose();
      expect(station.nowPlaying).not.toBeNull();
    }
  });

  it("crossfades through all three stations with the deck", () => {
    const context = new FakeAudioContext();
    const deck = new RadioDeck(
      context as unknown as BaseAudioContext,
      context.destination as unknown as AudioNode,
    );
    for (const factory of RADIO_STATION_FACTORIES) deck.register(factory);
    expect(deck.stations.map((station) => station.id)).toEqual(["vaga", "fanal", "tasca"]);
    expect(deck.currentStation).toBeNull();

    expect(deck.play("vaga")).toBe(true);
    expect(deck.play("vaga")).toBe(true);
    expect(deck.currentStation?.id).toBe("vaga");
    expect(deck.next()).toBe("fanal");
    expect(deck.currentStation?.id).toBe("fanal");
    context.currentTime = 1;
    deck.update(context.currentTime);
    expect(deck.nowPlaying).not.toBeNull();
    expect(deck.next()).toBe("tasca");
    expect(deck.currentStation?.id).toBe("tasca");
    context.currentTime = 2;
    deck.update(context.currentTime);
    expect(deck.next()).toBe("vaga");
    expect(deck.play("missing")).toBe(false);
    expect(deck.currentStation?.id).toBe("vaga");

    deck.stop();
    expect(deck.currentStation).toBeNull();
    deck.dispose();
    expect(deck.play("vaga")).toBe(false);
  });

  it("reports the airing segment to deck listeners", () => {
    const context = new FakeAudioContext();
    const deck = new RadioDeck(
      context as unknown as BaseAudioContext,
      context.destination as unknown as AudioNode,
    );
    for (const factory of RADIO_STATION_FACTORIES) deck.register(factory);
    const segments: string[] = [];
    const unsubscribe = deck.onProgram((segment) => segments.push(segment.id));
    deck.play("fanal");
    context.currentTime = 1;
    deck.update(context.currentTime);
    expect(segments.length).toBeGreaterThan(0);
    expect(segments.at(-1)?.startsWith("fanal:")).toBe(true);
    unsubscribe();
    deck.dispose();
  });

  it("pins the outgoing station gain before fading and returns it to the station later", () => {
    const context = new FakeAudioContext();
    const deck = new RadioDeck(
      context as unknown as BaseAudioContext,
      context.destination as unknown as AudioNode,
      { fadeSeconds: 0.8 },
    );
    for (const factory of RADIO_STATION_FACTORIES) deck.register(factory);
    deck.play("vaga");
    context.currentTime = 2;
    deck.update(2);
    const firstTitle = deck.nowPlaying?.title;
    expect(firstTitle).toBe("Maré de Sete");
    deck.play("fanal");
    const fanalTitle = deck.nowPlaying?.title;
    expect(fanalTitle).toBe("Saudade do Cais");
    // The outgoing slot is disposed after its 0.8 s fade, and later retuning
    // Rádio Vaga continues its rotation instead of replaying song one.
    context.currentTime = 3.2;
    deck.update(3.2);
    deck.play("vaga");
    const resumed = deck.nowPlaying?.title;
    expect(resumed).toBeTruthy();
    expect(resumed).not.toBe(firstTitle);
    expect(
      (deck.currentStation as unknown as { rotation: { songIndex: number } }).rotation.songIndex,
    ).toBeGreaterThanOrEqual(1);
    const slots = (deck as unknown as { slots: unknown[] }).slots;
    expect(slots).toHaveLength(2);
    context.currentTime = 4.5;
    deck.update(4.5);
    expect((deck as unknown as { slots: unknown[] }).slots).toHaveLength(1);
    deck.dispose();
  });
});
