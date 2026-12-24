import { describe, expect, it } from "vitest";
import { playGunshot } from "./gunshot";
import { createAudioSystem } from "./system";

/** Records what a cue schedules; only the nodes a gunshot touches. */
function fakeContext() {
  const param = () => {
    const scheduled: number[] = [];
    const set = (value: number) => scheduled.push(value);
    return {
      value: 0,
      scheduled,
      setValueAtTime: set,
      linearRampToValueAtTime: set,
      exponentialRampToValueAtTime: set,
    };
  };
  const log = { started: 0, stopped: 0, buffers: [] as Float32Array[] };
  const node = <T extends object>(extra: T) => ({
    ...extra,
    connect: (next: unknown) => next,
    start: () => void log.started++,
    stop: () => void log.stopped++,
  });
  const oscillators: { frequency: ReturnType<typeof param> }[] = [];
  const filters: { type: string; frequency: ReturnType<typeof param> }[] = [];
  const keep = <T>(list: T[], item: T) => (list.push(item), item);
  return {
    log,
    oscillators,
    filters,
    currentTime: 0,
    sampleRate: 8000,
    destination: node({}),
    createGain: () => node({ gain: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createBufferSource: () => node({ buffer: null, loop: false }),
    createOscillator: () => keep(oscillators, node({ type: "", frequency: param() })),
    createBiquadFilter: () =>
      keep(filters, node({ type: "", frequency: param(), Q: param(), gain: param() })),
    createBuffer(_channels: number, length: number) {
      const data = keep(log.buffers, new Float32Array(length));
      return { getChannelData: () => data };
    },
  };
}
type Fake = ReturnType<typeof fakeContext>;
const shoot = (fake: Fake, kind: "brisa" | "nortada") =>
  playGunshot(fake as unknown as AudioContext, fake.destination as unknown as AudioNode, {
    kind,
    pan: 0.25,
    distance: 4,
  });

describe("procedural gunshot", () => {
  it("synthesises a short crack, thump and tick and stops every source", () => {
    const fake = fakeContext();
    shoot(fake, "brisa");
    expect(fake.oscillators).toHaveLength(2);
    expect(fake.filters.find(({ type }) => type === "bandpass")?.frequency.value).toBe(1500);
    expect(fake.log).toMatchObject({ started: 3, stopped: 3 });
    // Automatic fire reuses the noise instead of refilling it for every shot.
    shoot(fake, "brisa");
    expect(fake.log.buffers).toHaveLength(1);
  });

  it("gives the heavier weapon a lower crack and longer noise", () => {
    const light = fakeContext();
    const heavy = fakeContext();
    shoot(light, "brisa");
    shoot(heavy, "nortada");
    expect(heavy.filters.find(({ type }) => type === "bandpass")?.frequency.value).toBe(900);
    expect(heavy.log.buffers[0]!.length).toBeGreaterThan(light.log.buffers[0]!.length);
    expect(heavy.oscillators[0]!.frequency.scheduled[0]).toBe(150);
    expect(light.oscillators[0]!.frequency.scheduled[0]).toBe(220);
  });

  it("stays silent, and creates no context, until the player turns sound on", async () => {
    const events = { on: () => () => undefined, emit: () => undefined };
    const audio = createAudioSystem({ events, gestureTarget: null, autoUnlock: false });
    audio.gunshot({ x: 0, y: 0, z: 0 }, "brisa");
    expect(audio.state).toBe("idle");
    await audio.dispose();
  });
});
