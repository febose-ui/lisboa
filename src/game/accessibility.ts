/**
 * Runtime accessibility state (R16.1) shared by systems that run every frame.
 * Settings write it through `applyAccessibility`; the camera and the input
 * loop read it without reaching into the settings UI.
 */
export type ColourVision = "standard" | "deuteranopia" | "protanopia" | "tritanopia";

export const FIELD_OF_VIEW = { min: 45, max: 80, standard: 54 } as const;

export const accessibility = {
  fieldOfView: FIELD_OF_VIEW.standard as number,
  toggleSprint: false,
};

export function applyAccessibility(next: { fieldOfView: number; toggleSprint: boolean }) {
  accessibility.fieldOfView = Math.max(
    FIELD_OF_VIEW.min,
    Math.min(FIELD_OF_VIEW.max, Number.isFinite(next.fieldOfView) ? next.fieldOfView : 54),
  );
  accessibility.toggleSprint = next.toggleSprint;
}

/** Hold or toggle for a held action such as sprint. In toggle mode a press
 * latches the action until the next press, or until the player stops. */
export function createHoldLatch() {
  let latched = false;
  let wasHeld = false;
  return {
    update(held: boolean, toggle: boolean, moving: boolean) {
      const pressed = held && !wasHeld;
      wasHeld = held;
      if (!toggle) {
        latched = false;
        return held;
      }
      if (pressed) latched = !latched;
      if (!moving) latched = false;
      return latched;
    },
  };
}

/** True when the player asked for high contrast or the platform demands it. */
export function wantsHighContrast(setting: boolean, media: (query: string) => boolean) {
  return setting || media("(prefers-contrast: more)") || media("(forced-colors: active)");
}
