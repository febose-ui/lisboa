import { describe, expect, it } from "vitest";
import {
  createGarageService,
  pickRespray,
  repairCost,
  RESPRAY_SECONDS,
  type Garage,
  type GarageFrame,
} from "./garages";

const garage: Garage = {
  id: "oficina-test",
  name: "Oficina Teste",
  door: { x: 0, z: 0 },
  heading: 0,
  costEur: 150,
};
const frame = (over: Partial<GarageFrame> = {}): GarageFrame => ({
  position: { x: 1, z: 1 },
  driving: true,
  speedMps: 0.5,
  observed: false,
  wantedLevel: 3,
  moneyEur: 400,
  ...over,
});

describe("repaint garages (R7 C10)", () => {
  it("repaints a wanted car out of sight, once per visit, for a fee", () => {
    const service = createGarageService([garage]);
    let event = service.update(0.5, frame(), 0x2f7f78);
    expect(event.kind).toBe("working");
    for (let t = 0.5; t < RESPRAY_SECONDS && event.kind === "working"; t += 0.5)
      event = service.update(0.5, frame(), 0x2f7f78);
    expect(event.kind).toBe("resprayed");
    if (event.kind === "resprayed") {
      expect(event.colour).not.toBe(0x2f7f78);
      expect(event.costEur).toBe(150);
    }
    expect(service.update(1, frame(), 0x2f7f78).kind).toBe("none");
    service.update(0.1, frame({ position: { x: 30, z: 0 } }));
    expect(service.update(0.1, frame()).kind).toBe("working");
  });

  it("refuses while a patrol is watching, without money, when clean or when moving", () => {
    const service = createGarageService([garage]);
    const reason = (over: Partial<GarageFrame>) => {
      const event = service.update(1, frame(over));
      return event.kind === "hint" ? event.reason : event.kind;
    };
    expect(reason({ observed: true })).toBe("watched");
    expect(reason({ moneyEur: 20 })).toBe("money");
    expect(reason({ wantedLevel: 0 })).toBe("clean");
    expect(reason({ speedMps: 6 })).toBe("slow");
    expect(reason({ driving: false })).toBe("none");
    expect(reason({ position: { x: 20, z: 0 } })).toBe("none");
  });

  it("repairs a damaged car for less when nobody is after it, watched or not", () => {
    const service = createGarageService([garage]);
    const damaged = frame({ wantedLevel: 0, damaged: true, observed: true });
    expect(service.update(0.5, damaged).kind).toBe("working");
    expect(service.update(RESPRAY_SECONDS, damaged)).toEqual({
      kind: "repaired",
      garage,
      costEur: repairCost(garage),
    });
    expect(repairCost(garage)).toBeLessThan(garage.costEur);
    expect(service.update(1, damaged).kind).toBe("none");
    const broke = createGarageService([garage]).update(1, { ...damaged, moneyEur: 5 });
    expect(broke).toMatchObject({ kind: "hint", reason: "money" });
  });

  it("restarts the job if the car is seen half-way through", () => {
    const service = createGarageService([garage]);
    service.update(1.5, frame());
    service.update(0.1, frame({ observed: true }));
    const event = service.update(1.5, frame());
    expect(event.kind).toBe("working");
  });
});

describe("garages fitted while streaming (R7 C10)", () => {
  it("finds a garage added after the service was created", () => {
    const fitted: Garage[] = [];
    const service = createGarageService(() => fitted);
    const frame = {
      position: { x: 10, z: 0 },
      driving: true,
      speedMps: 0,
      observed: false,
      wantedLevel: 3,
      moneyEur: 500,
    };
    expect(service.update(0.5, frame).kind).toBe("none");
    fitted.push({ id: "late", name: "Late", door: { x: 10, z: 1 }, heading: 0, costEur: 150 });
    expect(service.update(0.5, frame).kind).toBe("working");
    expect(service.garages).toHaveLength(1);
  });
});

describe("repaint colours (R7 C10)", () => {
  it("always picks a colour clearly different from the current paint", () => {
    const teal = 0x2e6f68;
    for (let seed = 0; seed < 16; seed++) {
      const colour = pickRespray(seed, teal);
      const diff = [16, 8, 0].reduce(
        (sum, shift) => sum + Math.abs(((colour >> shift) & 255) - ((teal >> shift) & 255)),
        0,
      );
      expect(diff).toBeGreaterThanOrEqual(150);
    }
  });
});
