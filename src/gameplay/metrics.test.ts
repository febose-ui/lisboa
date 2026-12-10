import { describe, expect, it } from "vitest";
import { createMissionBriefs, createPlaythroughEvents } from "./fixtures";
import { createGameplaySystem } from "./runtime";

describe("gameplay fixture cost", () => {
  it("measures repeated five-mission playthroughs and the save size", () => {
    const briefs = createMissionBriefs();
    const iterations = 100;
    let saveBytes = 0;
    const started = performance.now();
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const system = createGameplaySystem();
      for (const brief of briefs) {
        system.start(brief.mission);
        for (const event of createPlaythroughEvents(brief.mission)) system.applyEvent(event);
      }
      saveBytes = new TextEncoder().encode(system.serializeSave()).length;
    }
    const elapsed = performance.now() - started;
    console.log(
      `gameplay benchmark: ${iterations} five-mission runs in ${elapsed.toFixed(1)} ms ` +
        `(${(elapsed / iterations).toFixed(3)} ms/run), save ${saveBytes} bytes`,
    );
    expect(elapsed).toBeLessThan(2000);
    expect(saveBytes).toBeGreaterThan(0);
  });
});
