import { describe, expect, it } from "vitest";
import type { EventBus, GameEvents } from "../contracts";
import { playGunshot } from "./gunshot";
import { createAudioSystem } from "./system";
import { FakeAudioContext } from "./test-helpers";

function createBus(): EventBus<GameEvents> {
  const target = new EventTarget();
  return {
    on(name, listener) {
      const wrapped = (event: Event) => listener((event as CustomEvent<never>).detail);
      target.addEventListener(String(name), wrapped);
      return () => target.removeEventListener(String(name), wrapped);
    },
    emit(name, event) {
      target.dispatchEvent(new CustomEvent(String(name), { detail: event }));
    },
  };
}

describe("procedural gunshot", () => {
  it("synthesises a short crack, thump and tick and stops every source", () => {
    const fake = new FakeAudioContext();
    playGunshot(fake as unknown as AudioContext, fake.destination as unknown as AudioNode, {
      kind: "brisa",
      pan: 0.25,
      distance: 4,
      gain: 1,
    });
    expect(fake.oscillators).toHaveLength(2);
    expect(fake.sources).toHaveLength(3);
    const bandpass = fake.filters.find((filter) => filter.type === "bandpass");
    expect(bandpass?.frequency.value).toBe(1500);
    expect(fake.buffers).toHaveLength(1);
    expect(fake.started).toHaveLength(3);
    expect(fake.stopped).toHaveLength(3);
    expect(fake.gains.some((gain) => gain.gain.scheduled.length > 0)).toBe(true);
  });

  it("gives the heavier weapon a lower crack and longer noise", () => {
    const light = new FakeAudioContext();
    playGunshot(light as unknown as AudioContext, light.destination as unknown as AudioNode, {
      kind: "brisa",
    });
    const heavy = new FakeAudioContext();
    playGunshot(heavy as unknown as AudioContext, heavy.destination as unknown as AudioNode, {
      kind: "nortada",
    });
    expect(heavy.filters.find((filter) => filter.type === "bandpass")?.frequency.value).toBe(900);
    expect(heavy.buffers[0]!.channels[0]!.length).toBeGreaterThan(
      light.buffers[0]!.channels[0]!.length,
    );
    expect(heavy.oscillators[0]?.frequency.scheduled[0]?.value).toBe(150);
    expect(light.oscillators[0]?.frequency.scheduled[0]?.value).toBe(220);
  });

  it("plays through the audio system only after unlock", async () => {
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: createBus(),
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    const before = fake.oscillators.length;
    audio.gunshot({ x: 0, y: 0, z: 0 }, "brisa");
    expect(fake.oscillators.length).toBe(before);
    expect(await audio.unlock()).toBe(true);
    const unlocked = fake.oscillators.length;
    audio.gunshot({ x: 6, y: 0, z: 0 }, "nortada");
    expect(fake.oscillators.length).toBe(unlocked + 2);
    await audio.dispose();
  });
});
