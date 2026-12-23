import { describe, expect, it } from "vitest";
import { uncreditedSources } from "./credits";
import { CONTROL_GROUPS, CREDIT_ENTRIES, trapFocusIndex } from "./menu";
import { STRINGS } from "./strings";

describe("pause menu content", () => {
  it("lists controls for every gameplay area in both locales", () => {
    const ids = CONTROL_GROUPS.map((group) => group.id);
    expect(ids).toEqual(["on-foot", "driving", "map", "radio", "leash", "photo", "other"]);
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

  it("credits every source listed in ASSETS.md in both locales", () => {
    expect(CREDIT_ENTRIES.map((entry) => entry.id)).toEqual([
      "osm",
      "copernicus",
      "polyhaven",
      "arvoredo",
      "candeeiros",
      "mapzen",
      "original",
    ]);
    for (const entry of CREDIT_ENTRIES) {
      for (const locale of ["pt-PT", "en"] as const) {
        expect(STRINGS[locale][entry.nameKey]).toBeTruthy();
        expect(STRINGS[locale][entry.valueKey]).toBeTruthy();
        expect(STRINGS[locale][entry.licenceKey]).toBeTruthy();
      }
    }
    const osm = CREDIT_ENTRIES.find((entry) => entry.id === "osm");
    expect(osm?.url).toContain("openstreetmap.org");
    expect(STRINGS.en[osm!.licenceKey]).toContain("ODbL");
    expect(STRINGS["pt-PT"][osm!.licenceKey]).toContain("ODbL");
    const copernicus = CREDIT_ENTRIES.find((entry) => entry.id === "copernicus");
    expect(copernicus?.url).toContain("copernicus.eu");
    expect(STRINGS.en[copernicus!.valueKey]).toContain("GLO-30");
    expect(STRINGS["pt-PT"][copernicus!.valueKey]).toContain("GLO-30");
    expect(CREDIT_ENTRIES.find((entry) => entry.id === "polyhaven")?.url).toContain("polyhaven");
    expect(CREDIT_ENTRIES.find((entry) => entry.id === "arvoredo")?.url).toContain("arvoredo");
    expect(CREDIT_ENTRIES.find((entry) => entry.id === "candeeiros")?.url).toContain("candeeiros");
    expect(CREDIT_ENTRIES.find((entry) => entry.id === "mapzen")?.url).toContain("tilezen");
    const original = CREDIT_ENTRIES.find((entry) => entry.id === "original");
    expect(STRINGS.en[original!.valueKey]).toContain("original or CC0");
    expect(STRINGS["pt-PT"][original!.valueKey]).toContain("originais ou CC0");
  });

  it("does not repeat credited manifest sources under additional sources", () => {
    const source = (name: string, url: string) => ({
      name,
      url,
      license: "CC0-1.0",
      attribution: name,
    });
    const sources = [
      source("OpenStreetMap", "https://www.openstreetmap.org/copyright"),
      source("Copernicus GLO-30 Digital Surface Model", "https://dataspace.copernicus.eu"),
      source("Lisbon Arvoredo", "https://dados.cm-lisboa.pt/en/dataset/arvoredo"),
      source(
        "Lisbon Candeeiros de Iluminação Pública",
        "https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica",
      ),
      source("Synthetic fixture", "https://example.invalid/fixture"),
    ];
    expect(uncreditedSources(sources).map((source) => source.name)).toEqual(["Synthetic fixture"]);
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
