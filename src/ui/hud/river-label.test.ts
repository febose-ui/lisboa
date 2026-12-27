import { expect, it } from "vitest";
import type { GameRuntime } from "../../game/runtime";
import { createHudContext } from "./context";

it("updates the district after a frozen jump and locates the museum ships in Almada", () => {
  const label = { textContent: "" };
  const location = { hidden: false, querySelector: () => label };
  const game = { dataset: {}, querySelector: () => location };
  const point = { x: -11, y: 1, z: 34 };
  const hud = createHudContext(
    {
      game,
      real: true,
      streamed: true,
      play: { qaFrozen: true },
      landmarks: { nearest: () => (point.z > 2000 ? "Barracuda" : undefined) },
    } as unknown as GameRuntime,
    () => point,
  );
  hud.district(0.1);
  expect(label.textContent).toContain("Lisboa");
  point.x = -985;
  point.z = 2150;
  hud.district(0.6);
  expect(label.textContent).toBe("Barracuda, Almada");
  hud.district(6);
  expect(location.hidden).toBe(false);
});
