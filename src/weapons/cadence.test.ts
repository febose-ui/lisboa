import { expect, it } from "vitest";
import { createWeaponSystem, WEAPONS } from "./state";

it("keeps a sustained burst on its simulation clock at low and high frame rates", () => {
  for (const hz of [10, 15, 30, 60, 144]) {
    const weapon = createWeaponSystem("nortada");
    weapon.draw();
    expect(weapon.fire().fired).toBe(true);
    let followUps = 0;
    for (let i = 0; i < hz; i++) if (weapon.step(1 / hz, true).shot) followUps++;
    expect(followUps).toBe(Math.floor(1 / WEAPONS.nortada.fireIntervalSeconds));
    expect(weapon.state.ammo.nortada).toBe(24 - followUps - 1);
  }
});

it("never banks idle time for an instant burst or repeats a semi-automatic shot", () => {
  const weapon = createWeaponSystem("nortada");
  weapon.draw();
  weapon.fire();
  expect(weapon.step(2).shot).toBeUndefined();
  expect(weapon.step(0.1, true).shot?.weapon).toBe("nortada");
  expect(weapon.step(0.1, true).shot).toBeUndefined();
  weapon.select("brisa");
  expect(weapon.step(2, true).shot).toBeUndefined();
  expect(weapon.state.ammo.brisa).toBe(12);
});
