import { describe, expect, it } from "vitest";
import {
  COFFEE_EUR,
  createFade,
  entryRefusal,
  interiorActions,
  type InteriorPlace,
  nearestPlace,
  orderCoffee,
  sleep,
  wakeHour,
} from "./interiors";

const places: InteriorPlace[] = [
  { id: "safe", kind: "safehouse", name: "Casa", door: { x: 0, z: 0 }, heading: 0 },
  { id: "cafe", kind: "cafe", name: "Café", door: { x: 10, z: 0 }, heading: 0 },
  { id: "garage", kind: "garage", name: "Oficina", door: { x: 20, z: 0 }, heading: 0 },
];

describe("interiors (R7 C12)", () => {
  it("lets the player hide in the safe house while wanted, but not in view or by car", () => {
    const calm = { driving: false, observed: false, wantedLevel: 0 };
    expect(entryRefusal("safehouse", calm)).toBeUndefined();
    expect(entryRefusal("safehouse", { ...calm, wantedLevel: 3 })).toBeUndefined();
    expect(entryRefusal("safehouse", { ...calm, wantedLevel: 3, observed: true })).toBe("watched");
    expect(entryRefusal("safehouse", { ...calm, driving: true })).toBe("driving");
    expect(entryRefusal("cafe", { ...calm, wantedLevel: 1 })).toBe("wanted");
    expect(entryRefusal("cafe", calm)).toBeUndefined();
  });

  it("offers sleep in the safe house and coffee and jobs in the café", () => {
    expect(interiorActions("safehouse").map(({ id }) => id)).toEqual(["sleep"]);
    expect(interiorActions("cafe").map(({ id }) => id)).toEqual(["coffee", "jobs"]);
    expect(interiorActions("garage")).toEqual([]);
    for (const kind of ["safehouse", "cafe"] as const)
      for (const action of interiorActions(kind))
        expect(action.label["pt-PT"]).not.toBe(action.label.en);
  });

  it("sleeps to the next morning or evening at least six hours on", () => {
    expect(wakeHour(23)).toBe(8);
    expect(wakeHour(1)).toBe(8);
    expect(wakeHour(3)).toBe(20);
    expect(wakeHour(10)).toBe(20);
    expect(wakeHour(15)).toBe(8);
    expect(sleep(23)).toEqual({ wakeHour: 8, heal: true, clearHeat: true });
  });

  it("sells a bica that heals, and refuses without money or need", () => {
    expect(orderCoffee(10, 60)).toEqual({ ok: true, costEur: COFFEE_EUR, heal: 25 });
    expect(orderCoffee(1, 60)).toEqual({ ok: false, reason: "money" });
    expect(orderCoffee(10, 100)).toEqual({ ok: false, reason: "healthy" });
  });

  it("finds a door on foot within reach and ignores the garage bay", () => {
    expect(nearestPlace(places, { x: 1, z: 1 })?.id).toBe("safe");
    expect(nearestPlace(places, { x: 10, z: 2 })?.id).toBe("cafe");
    expect(nearestPlace(places, { x: 20, z: 0 })).toBeUndefined();
    expect(nearestPlace(places, { x: 5, z: 0 })).toBeUndefined();
  });

  it("fades out, switches once at full black and fades back in", () => {
    const fade = createFade(0.3);
    let switched = 0;
    expect(fade.start(() => switched++)).toBe(true);
    expect(fade.start(() => switched++)).toBe(false);
    fade.step(0.09);
    expect(fade.opacity).toBeCloseTo(0.3, 5);
    // A long frame is clamped, so a hitch cannot skip the black frame.
    fade.step(2);
    expect(fade.opacity).toBeCloseTo(19 / 30, 5);
    expect(switched).toBe(0);
    fade.step(0.1);
    fade.step(0.02);
    expect(switched).toBe(1);
    expect(fade.phase).toBe("in");
    expect(fade.opacity).toBe(1);
    fade.step(0.1);
    fade.step(0.1);
    fade.step(0.1);
    expect(fade.phase).toBe("idle");
    expect(fade.opacity).toBe(0);
    expect(switched).toBe(1);
  });
});
