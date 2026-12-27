import { describe, expect, it } from "vitest";
import { createEventBus, createGameClock } from "../stubs/core";
import { configureTimeMode, timePreset } from "./time-mode";

describe("time of day controls", () => {
  it.each([
    [8, "8"],
    [15, "15"],
    [20.5, "20.5"],
    [23, "23"],
    [-1, "23"],
    [27.5, "23"],
    [24, "23"],
    [6, "8"],
    [12, "15"],
    [19, "20.5"],
    [22, "23"],
  ] as const)("shows hour %s as preset %s", (h, preset) => {
    expect(timePreset(h)).toBe(preset);
  });
  it.each(["", "hour=", "hour=words", "hour=Infinity"])(
    "ignores absent or invalid hour %s",
    (search) => {
      const clock = createGameClock(createEventBus());
      configureTimeMode(true, new URLSearchParams(search), clock, null);
      expect(clock.state.timeOfDay).toBe(15);
    },
  );
  it.each(["?hour=20.75", "?qa=1&hour=20.75"])(
    "keeps precise time and updates the label for %s",
    (search) => {
      const clock = createGameClock(createEventBus());
      const select = Object.assign(new EventTarget(), { value: "15", hidden: true });
      const sync = configureTimeMode(
        true,
        new URLSearchParams(search),
        clock,
        select as HTMLSelectElement,
      );
      expect(clock.state.timeOfDay).toBe(20.75);
      expect(select.value).toBe("20.5");
      clock.setTimeOfDay(23.25);
      sync();
      expect(select.value).toBe("23");
      expect(clock.state.timeOfDay).toBe(23.25);
      select.value = "8";
      select.dispatchEvent(new Event("change"));
      expect(clock.state.timeOfDay).toBe(8);
    },
  );
});
