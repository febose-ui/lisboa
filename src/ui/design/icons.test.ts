import { describe, expect, it } from "vitest";
import { UI_ICON_NAMES, uiIcon, uiIconSprite } from "./icons";

describe("original UI icon set", () => {
  it("covers every required HUD and menu pictogram", () => {
    expect(UI_ICON_NAMES.length).toBeGreaterThanOrEqual(24);
    for (const required of ["wanted-star", "car", "map-pin", "camera", "gamepad", "keyboard"])
      expect(UI_ICON_NAMES).toContain(required);
  });

  it("uses a consistent SVG grid and stroke treatment", () => {
    const icon = uiIcon("wanted-star");
    expect(icon).toContain('viewBox="0 0 24 24"');
    expect(icon).toContain('stroke-width="1.75"');
    expect(icon).toContain('stroke-linejoin="round"');
  });

  it("emits every icon once in the inline sprite", () => {
    const sprite = uiIconSprite();
    for (const name of UI_ICON_NAMES) expect(sprite).toContain(`id="ui-icon-${name}"`);
  });
});
