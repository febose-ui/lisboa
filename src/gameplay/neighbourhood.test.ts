import { describe, it, expect } from "vitest";
import { personalGarage, FINISHES, JACKETS } from "./neighbourhood";
import { createGameplaySystem } from "./runtime";

describe("The neighbourhood", () => {
  it("saves the registered car, finish, engine and jacket in the mission save", () => {
    const game = createGameplaySystem();
    const garage = personalGarage(game);
    expect(garage.car()).toBeUndefined();
    expect(garage.repaint()).toBeUndefined();
    expect(garage.park("van", 0x211144, true)).toBe(true);
    expect(garage.repaint()).toBe(FINISHES[0]);
    expect(garage.outfit()).toBe(1);
    const restored = createGameplaySystem();
    expect(restored.load(game.serializeSave()).ok).toBe(true);
    expect(personalGarage(restored).car()).toEqual({
      model: "van",
      colour: FINISHES[0],
      tuned: true,
      sedan: false,
    });
    expect(restored.stat("wardrobe")).toBe(1);
  });
  it("retains a classic saloon on load and clears the variant on slot replacement", () => {
    const game = createGameplaySystem();
    personalGarage(game).park("hatchback", 0x015024, false, true);
    const loaded = createGameplaySystem();
    expect(loaded.load(game.serializeSave()).ok).toBe(true);
    const garage = personalGarage(loaded);
    expect(garage.car()?.sedan).toBe(true);
    garage.park("van", 0x456789);
    expect(garage.car()?.sedan).toBe(false);
  });
  it("refuses oversized vehicles and does not transfer a tune to another car", () => {
    const garage = personalGarage(createGameplaySystem());
    garage.park("taxi", 0, true);
    expect(garage.park("bus", 1)).toBe(false);
    expect(garage.car()).toEqual({ model: "taxi", colour: 0, tuned: true, sedan: false });
    expect(garage.park("tuktuk", 3)).toBe(true);
    expect(garage.car()?.tuned).toBe(false);
    for (let i = 1; i <= JACKETS.length; i++) expect(garage.outfit()).toBe(i % JACKETS.length);
  });
});
