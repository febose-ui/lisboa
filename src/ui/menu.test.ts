import { describe, expect, it } from "vitest";
import { CONTROL_GROUPS, CREDIT_ENTRIES, trapFocusIndex } from "./menu";
import { STRINGS } from "./strings";

describe("pause menu content", () => {
  it("lists controls for every gameplay area in both locales", () => {
    const ids = CONTROL_GROUPS.map((group) => group.id);
    expect(ids).toEqual(["on-foot", "driving", "map", "radio", "leash", "other"]);
    for (const group of CONTROL_GROUPS) {
      expect(group.rows.length).toBeGreaterThan(0);
      for (const locale of ["pt-PT", "en"] as const) {
        expect(STRINGS[locale][group.titleKey]).toBeTruthy();
        for (const row of group.rows) {
          expect(STRINGS[locale][row.labelKey]).toBeTruthy();
          expect(row.keys.trim()).not.toBe("");
        }
      }
    }
  });

  it("credits OSM ODbL, Copernicus GLO-30 and original assets", () => {
    expect(CREDIT_ENTRIES.map((entry) => entry.id)).toEqual(["osm", "copernicus", "original"]);
    const osm = CREDIT_ENTRIES.find((entry) => entry.id === "osm");
    expect(osm?.url).toContain("openstreetmap.org");
    expect(STRINGS.en[osm!.licenceKey]).toContain("ODbL");
    expect(STRINGS["pt-PT"][osm!.licenceKey]).toContain("ODbL");
    const copernicus = CREDIT_ENTRIES.find((entry) => entry.id === "copernicus");
    expect(copernicus?.url).toContain("copernicus.eu");
    expect(STRINGS.en[copernicus!.valueKey]).toContain("GLO-30");
    expect(STRINGS["pt-PT"][copernicus!.valueKey]).toContain("GLO-30");
    const original = CREDIT_ENTRIES.find((entry) => entry.id === "original");
    expect(STRINGS.en[original!.valueKey]).toContain("original or CC0");
    expect(STRINGS["pt-PT"][original!.valueKey]).toContain("originais ou CC0");
  });

  it("wraps keyboard focus inside the dialog", () => {
    expect(trapFocusIndex(0, 3, false)).toBe(1);
    expect(trapFocusIndex(2, 3, false)).toBe(0);
    expect(trapFocusIndex(0, 3, true)).toBe(2);
    expect(trapFocusIndex(1, 3, true)).toBe(0);
    expect(trapFocusIndex(-1, 3, false)).toBe(0);
    expect(trapFocusIndex(0, 0, false)).toBe(-1);
  });
});
