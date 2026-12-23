import { describe, expect, it } from "vitest";
import {
  formatClock,
  formatDistance,
  formatDuration,
  formatMoney,
  formatSpeed,
  interpolate,
  LOCALES,
  roadLabel,
  STRINGS,
  translate,
} from "./strings";

describe("W13 localization", () => {
  it("keeps pt-PT and en in exact key parity", () => {
    const pt = Object.keys(STRINGS["pt-PT"]).sort();
    const en = Object.keys(STRINGS.en).sort();
    expect(pt).toEqual(en);
    expect(pt.length).toBeGreaterThan(60);
    expect(LOCALES).toEqual(["pt-PT", "en"]);
  });

  it("has no empty strings", () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(STRINGS[locale])) {
        expect(value, `${locale}.${key}`).not.toBe("");
      }
    }
  });

  it("interpolates named placeholders without touching unknown braces", () => {
    expect(interpolate("{distance} · {duration}", { distance: "1,2 km", duration: "3 min" })).toBe(
      "1,2 km · 3 min",
    );
    expect(translate("en", "gpsDestination", { destination: "Sample Square" })).toBe(
      "To Sample Square",
    );
    expect(interpolate("{missing}", {})).toBe("{missing}");
    expect(interpolate("{a} {b}", { a: 1 })).toBe("1 {b}");
  });

  it("formats distances with the locale decimal separator", () => {
    expect(formatDistance(340, "pt-PT")).toBe("340 m");
    expect(formatDistance(1830.5, "pt-PT")).toBe("1,8 km");
    expect(formatDistance(1830.5, "en")).toBe("1.8 km");
  });

  it("formats durations in seconds, minutes and hours", () => {
    expect(formatDuration(25, "en")).toBe("25 s");
    expect(formatDuration(180, "en")).toBe("3 min");
    expect(formatDuration(3900, "pt-PT")).toBe("1 h 5 min");
  });

  it("formats a 24-hour clock and wraps midnight", () => {
    expect(formatClock(15)).toBe("15:00");
    expect(formatClock(25)).toBe("01:00");
    expect(formatClock(-1)).toBe("23:00");
    expect(formatClock(Number.NaN)).toBe("00:00");
  });

  it("formats metric and imperial speed", () => {
    expect(formatSpeed(10, "en", "metric")).toBe("36");
    expect(formatSpeed(10, "en", "imperial")).toBe("22");
    expect(formatSpeed(-5, "en", "metric")).toBe("0");
  });

  it("formats euros per locale", () => {
    expect(formatMoney(40, "pt-PT")).toContain("40");
    expect(formatMoney(40, "en")).toContain("40");
    expect(formatMoney(Number.NaN, "en")).toContain("0");
  });

  it("keeps player-facing copy free of developer jargon", () => {
    for (const locale of LOCALES) {
      for (const key of ["fixtureBadge", "fixtureNotice", "fixtureLabel", "contract"] as const) {
        expect(STRINGS[locale][key], `${locale}.${key}`).not.toMatch(/W13|fixture|contract/i);
      }
    }
  });

  it("translates every road class in both locales", () => {
    expect(roadLabel("pt-PT", "motorway")).toBe("Autoestrada");
    expect(roadLabel("en", "residential")).toBe("Residential");
    expect(roadLabel("en", "unknown_class")).toBe("unknown_class");
  });
});
