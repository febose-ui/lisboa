import { describe, expect, it } from "vitest";
import {
  lisbonRouteWeight,
  lisbonTrafficType,
  lisbonTrafficWeights,
  onBusRoute,
  riderFor,
} from "./lisbon-traffic-mix";

function shares(district: string, hour: number) {
  const counts = new Map<string, number>();
  for (let i = 0; i < 1000; i++) {
    const type = lisbonTrafficType(district, hour, (i + 0.5) / 1000);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return (type: string) => (counts.get(type) ?? 0) / 1000;
}

describe("Lisbon traffic mix (R7 C9)", () => {
  it("puts tuk-tuks in the sightseeing districts by day only", () => {
    expect(shares("alfama", 15)("tuktuk")).toBeGreaterThan(0.08);
    expect(shares("alfama", 2)("tuktuk")).toBe(0);
    expect(shares("avenida", 15)("tuktuk")).toBe(0);
  });

  it("brings delivery scooters out at meal times and taxis at night", () => {
    expect(shares("avenida", 13)("motorbike")).toBeGreaterThan(shares("avenida", 10)("motorbike"));
    expect(shares("avenida", 2)("taxi")).toBeGreaterThan(shares("avenida", 15)("taxi"));
  });

  it("keeps buses out of Alfama's lanes", () => {
    expect(lisbonTrafficWeights("alfama", 12).bus).toBe(0);
    expect(shares("alfama", 12)("bus")).toBe(0);
  });

  it("starts buses only on their real routes and keeps them there", () => {
    expect(onBusRoute("Avenida Infante Dom Henrique")).toBe(true);
    expect(onBusRoute("Rua dos Remédios")).toBe(false);
    expect(lisbonTrafficWeights("baixa", 12).bus).toBe(0);
    expect(lisbonTrafficWeights("baixa", 12, true).bus).toBeGreaterThan(8);
    const onRoute = (i: number) => lisbonTrafficType("baixa", 12, (i + 0.5) / 400, true);
    expect(
      Array.from({ length: 400 }, (_, i) => onRoute(i)).filter((t) => t === "bus").length,
    ).toBeGreaterThan(30);
    expect(lisbonRouteWeight("bus", "Rua da Prata")).toBeGreaterThan(1);
    expect(lisbonRouteWeight("bus", "Rua Augusta")).toBe(0);
    expect(lisbonRouteWeight("taxi", "Rua Augusta")).toBe(1);
  });

  it("gives every scooter and tuk-tuk a stable rider", () => {
    const a = riderFor("traffic-7", "motorbike", 13);
    expect(a.rider).toEqual(riderFor("traffic-7", "motorbike", 13).rider);
    expect(riderFor("traffic-7", "hatchback", 13)).toEqual({});
    expect(riderFor("traffic-9", "tuktuk", 13).cargo).toBe(false);
  });
});
