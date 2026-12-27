import { describe, expect, it } from "vitest";
import { emptyRoutePlan, type RoutePlan } from "../route";
import { STRINGS, translate, type Locale } from "../strings";
import { gpsCardText, ROUTE_FAILURE_KEYS } from "./gps-card";

const base = (locale: Locale) => ({
  label: null,
  hasPlayer: true,
  clockHours: 15,
  locale,
  t: (key: Parameters<typeof translate>[1], vars?: Parameters<typeof translate>[2]) =>
    translate(locale, key, vars),
});

const ok = (distanceM: number, durationS: number): RoutePlan => ({
  ...emptyRoutePlan("unreachable", { x: 0, z: 0 }, { x: 0, z: 0 }),
  status: "ok",
  distanceM,
  durationS,
});

describe("gpsCardText", () => {
  it("is idle without a route and asks for a position without a player", () => {
    expect(gpsCardText({ ...base("en"), route: null }).status).toBe("idle");
    expect(gpsCardText({ ...base("en"), route: null, hasPlayer: false }).title).toBe(
      STRINGS.en.gpsNoPosition,
    );
  });

  it("summarises an active route with an arrival time", () => {
    const text = gpsCardText({ ...base("en"), route: ok(1200, 300) });
    expect(text.status).toBe("active");
    expect(text.detail).toContain(translate("en", "gpsArrival", { time: "15:05" }));
  });

  it("names the destination when the route has a label", () => {
    const text = gpsCardText({
      ...base("pt-PT"),
      route: ok(1200, 300),
      label: { en: "Rossio", "pt-PT": "Rossio" },
    });
    expect(text.title).toContain("Rossio");
    expect(text.detail).toContain(" · ");
  });

  it("reports arrival under a metre", () => {
    expect(gpsCardText({ ...base("pt-PT"), route: ok(0.5, 1) }).title).toBe(
      STRINGS["pt-PT"].gpsArrived,
    );
  });

  it("explains every routing failure in both languages", () => {
    for (const [status, key] of Object.entries(ROUTE_FAILURE_KEYS)) {
      const route = { ...ok(0, 0), status } as RoutePlan;
      expect(gpsCardText({ ...base("en"), route }).detail).toBe(STRINGS.en[key]);
      expect(STRINGS["pt-PT"][key]).toBeTruthy();
    }
  });
});
