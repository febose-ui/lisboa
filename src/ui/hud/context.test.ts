import { expect, it } from "vitest";
import type { GameRuntime } from "../../game/runtime";
import { createHudContext } from "./context";

function setup() {
  const label = { textContent: "" };
  const location = { hidden: false, querySelector: () => label };
  const game = { dataset: {}, querySelector: () => location };
  const play = { qaFrozen: false, ride: undefined as { label: string } | undefined };
  const hud = createHudContext(
    { game, real: true, streamed: true, play } as unknown as GameRuntime,
    () => ({ x: -11, y: 1, z: 34 }),
  );
  return { hud, location, label, play };
}

it("expires walking and driving tips independently and always shows contextual actions", () => {
  const { hud, play } = setup();
  expect(hud.showHints(9, false, false)).toBe(false);
  expect(hud.showHints(0.1, false, true)).toBe(true);
  play.qaFrozen = true;
  expect(hud.showHints(9, true, false)).toBe(true);
  play.qaFrozen = false;
  expect(hud.showHints(9, true, false)).toBe(false);
});

it("restores the location after a change without constantly resurfacing the same label", () => {
  const { hud, location, label, play } = setup();
  hud.district(0.1);
  expect(label.textContent).toContain("Lisboa");
  hud.district(6);
  expect(location.hidden).toBe(true);
  play.ride = { label: "Bica" };
  hud.district(0.6);
  expect(location.hidden).toBe(false);
  expect(label.textContent).toContain("Bica");
});
