import { describe, expect, it } from "vitest";
import { Siren, pursuitSirenLevel, sirenPan } from "./siren";
import { FakeAudioContext } from "./test-helpers";

const listener = { x: 0, y: 0, z: 0 };

describe("police siren", () => {
  it("builds a two-tone wail and fades its gain with the wanted level", () => {
    const context = new FakeAudioContext();
    const destination = context.createGain();
    const siren = new Siren(
      context as unknown as AudioContext,
      destination as unknown as AudioNode,
    );
    expect(context.oscillators).toHaveLength(2);
    const [tone, swap] = context.oscillators;
    expect(tone?.type).toBe("square");
    expect(tone?.frequency.value).toBe(510);
    expect(swap?.type).toBe("square");
    expect(swap?.frequency.value).toBe(0.9);
    expect(tone?.startedAt).not.toBeNull();
    expect(swap?.startedAt).not.toBeNull();
    expect(context.filters[0]?.type).toBe("lowpass");
    expect(context.filters[0]?.frequency.value).toBe(1500);

    const output = context.gains[1]!;
    expect(output.gain.value).toBe(0);
    siren.set(1);
    expect(output.gain.targets.at(-1)).toBeCloseTo(0.12);
    siren.set(0.5);
    expect(output.gain.targets.at(-1)).toBeCloseTo(0.06);
    siren.set(4);
    expect(output.gain.targets.at(-1)).toBeCloseTo(0.12);
    siren.set(-1);
    expect(output.gain.targets.at(-1)).toBe(0);

    siren.dispose();
    expect(context.oscillators.every((oscillator) => oscillator.stoppedAt !== null)).toBe(true);
    expect(output.connections).toHaveLength(0);
  });

  it("is silent without an active chase and loud when a patrol is nearby", () => {
    expect(pursuitSirenLevel(listener, 0, [{ position: { x: 5, y: 0, z: 0 } }])).toBe(0);
    expect(pursuitSirenLevel(listener, 1, [])).toBe(0);
    expect(pursuitSirenLevel(listener, 0, [])).toBe(0);
    expect(pursuitSirenLevel(listener, 1, [{ position: { x: 500, y: 0, z: 0 } }])).toBe(0);

    const close = pursuitSirenLevel(listener, 1, [{ position: { x: 10, y: 0, z: 0 } }]);
    expect(close).toBeGreaterThan(0.7);
    expect(close).toBeLessThanOrEqual(1);

    const near = pursuitSirenLevel(listener, 2, [
      { position: { x: 40, y: 0, z: 0 } },
      { position: { x: 20, y: 0, z: 0 } },
    ]);
    expect(near).toBeCloseTo((1 - 20 / 160) ** 2);
    expect(near).toBeGreaterThan(
      pursuitSirenLevel(listener, 2, [{ position: { x: 80, y: 0, z: 0 } }]),
    );
  });

  it("pans toward the nearest patrol and releases its oscillators when the chase ends", () => {
    const context = new FakeAudioContext();
    const destination = context.createGain();
    const siren = new Siren(
      context as unknown as AudioContext,
      destination as unknown as AudioNode,
    );
    siren.set(1, 0.75);
    expect(context.panners[0]?.pan.value).toBeCloseTo(0.75);
    siren.release();
    expect(context.gains[1]?.gain.targets.at(-1)).toBe(0);
    expect(context.oscillators.every((oscillator) => oscillator.stoppedAt !== null)).toBe(true);
    siren.set(1);
    expect(context.gains[1]?.gain.targets.at(-1)).toBe(0);
    siren.dispose();
    siren.dispose();

    expect(sirenPan(listener, 0, [{ position: { x: 10, y: 0, z: 0 } }])).toBeCloseTo(1);
    expect(sirenPan(listener, 0, [{ position: { x: -10, y: 0, z: 0 } }])).toBeCloseTo(-1);
    expect(sirenPan(listener, Math.PI / 2, [{ position: { x: -10, y: 0, z: 0 } }])).toBeCloseTo(0);
    expect(sirenPan(listener, 0, [])).toBe(0);
  });
});
