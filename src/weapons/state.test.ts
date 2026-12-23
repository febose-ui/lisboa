import { describe, expect, it } from "vitest";
import { blocksFastTravel, createWantedSystem } from "../gameplay/wanted";
import { WEAPONS, WEAPON_IDS, createWeaponSystem } from "./state";

describe("weapon state", () => {
  it("starts stowed with full magazines and two original weapons", () => {
    const weapons = createWeaponSystem();
    expect(WEAPON_IDS).toEqual(["brisa", "nortada"]);
    expect(WEAPONS.brisa.name).toBe("Brisa P-9");
    expect(WEAPONS.nortada.name).toBe("Nortada C-4");
    expect(WEAPONS.brisa.magazineSize).toBe(12);
    expect(WEAPONS.nortada.magazineSize).toBe(24);
    expect(WEAPONS.nortada.automatic).toBe(true);
    expect(weapons.state).toMatchObject({
      drawn: false,
      active: "brisa",
      ammo: { brisa: 12, nortada: 24 },
      reloading: false,
      aiming: false,
      shotsFired: 0,
      reloads: 0,
    });
    expect(weapons.fire()).toEqual({ fired: false, reason: "stowed" });
    expect(weapons.reload()).toBe(false);
  });

  it("draws, fires with a cooldown and stows again", () => {
    const weapons = createWeaponSystem();
    expect(weapons.draw()).toBe(true);
    expect(weapons.draw()).toBe(false);
    const first = weapons.fire();
    expect(first.fired).toBe(true);
    expect(first.shot).toMatchObject({ weapon: "brisa", spreadRadians: 0.018 });
    expect(weapons.state.ammo.brisa).toBe(11);
    expect(weapons.state.shotsFired).toBe(1);
    expect(weapons.state.recoil).toBeGreaterThan(0);
    expect(weapons.fire()).toEqual({ fired: false, reason: "cooldown" });
    weapons.step(0.3);
    expect(weapons.fire().fired).toBe(true);
    expect(weapons.state.ammo.brisa).toBe(10);
    expect(weapons.toggleDraw()).toBe(true);
    expect(weapons.state.drawn).toBe(false);
    expect(weapons.state.aiming).toBe(false);
    expect(weapons.fire()).toEqual({ fired: false, reason: "stowed" });
  });

  it("aims with a tighter spread and smooths the aim amount", () => {
    const weapons = createWeaponSystem();
    weapons.draw();
    weapons.setAiming(true);
    expect(weapons.state.aiming).toBe(true);
    weapons.step(0.1);
    expect(weapons.state.aim).toBeGreaterThan(0.5);
    const shot = weapons.fire();
    expect(shot.shot?.spreadRadians).toBe(WEAPONS.brisa.aimSpreadRadians);
    weapons.setAiming(false);
    weapons.step(0.2);
    expect(weapons.state.aim).toBeLessThan(0.5);
    weapons.stow();
    weapons.setAiming(true);
    expect(weapons.state.aiming).toBe(false);
  });

  it("reloads after the magazine is empty and cancels on stow", () => {
    const weapons = createWeaponSystem();
    weapons.draw();
    for (let index = 0; index < 12; index += 1) {
      expect(weapons.fire().fired).toBe(true);
      weapons.step(WEAPONS.brisa.fireIntervalSeconds);
    }
    expect(weapons.state.ammo.brisa).toBe(0);
    const empty = weapons.fire();
    expect(empty).toEqual({ fired: false, reason: "empty", startedReload: true });
    expect(weapons.state.reloading).toBe(true);
    expect(weapons.state.reloadProgress).toBe(0);
    expect(weapons.fire()).toEqual({ fired: false, reason: "reloading" });
    weapons.step(0.5);
    expect(weapons.state.reloadProgress).toBeGreaterThan(0);
    expect(weapons.state.reloading).toBe(true);
    const done = weapons.step(1);
    expect(done.reloaded).toBe(true);
    expect(weapons.state.reloading).toBe(false);
    expect(weapons.state.ammo.brisa).toBe(12);
    expect(weapons.state.reloads).toBe(1);

    weapons.fire();
    weapons.step(0.3);
    expect(weapons.reload()).toBe(true);
    expect(weapons.state.reloading).toBe(true);
    weapons.stow();
    expect(weapons.state.reloading).toBe(false);
    expect(weapons.state.ammo.brisa).toBe(11);
  });

  it("switches weapons, refills and resets", () => {
    const weapons = createWeaponSystem();
    expect(weapons.select("nortada")).toBe(true);
    expect(weapons.state).toMatchObject({ active: "nortada", drawn: true, ammo: { nortada: 24 } });
    expect(weapons.select("nortada")).toBe(false);
    expect(weapons.fire().shot?.weapon).toBe("nortada");
    expect(weapons.state.ammo.nortada).toBe(23);
    expect(weapons.next()).toBe("brisa");
    expect(weapons.state.active).toBe("brisa");
    weapons.refill();
    expect(weapons.state.ammo).toEqual({ brisa: 12, nortada: 24 });
    weapons.reset();
    expect(weapons.state).toMatchObject({
      drawn: false,
      active: "brisa",
      ammo: { brisa: 12, nortada: 24 },
      shotsFired: 0,
      reloads: 0,
    });
  });

  it("keeps the shared fire cooldown when switching weapons", () => {
    const weapons = createWeaponSystem();
    weapons.draw();
    expect(weapons.fire().fired).toBe(true);
    expect(weapons.select("nortada")).toBe(true);
    expect(weapons.fire()).toEqual({ fired: false, reason: "cooldown" });
    weapons.step(WEAPONS.brisa.fireIntervalSeconds);
    expect(weapons.fire().fired).toBe(true);
    expect(weapons.state.ammo.nortada).toBe(23);
  });

  it("recovers recoil over time", () => {
    const weapons = createWeaponSystem();
    weapons.draw();
    weapons.fire();
    const kick = weapons.state.recoil;
    expect(kick).toBeGreaterThan(0);
    weapons.step(0.1);
    expect(weapons.state.recoil).toBeLessThan(kick);
    weapons.step(1);
    expect(weapons.state.recoil).toBe(0);
  });
});

describe("weapon heat", () => {
  it("raises wanted heat and locks fast travel when firing in public", () => {
    const wanted = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    expect(wanted.state.level).toBe(0);
    const first = wanted.report("weapon");
    expect(first).toMatchObject({ level: 1, pursuit: true, evading: false, incidents: 1 });
    expect(first.heat).toBeCloseTo(0.12);
    expect(blocksFastTravel(first)).toBe(true);
    const second = wanted.report("weapon");
    expect(second).toMatchObject({ level: 2, incidents: 2 });
    expect(second.heat).toBeCloseTo(0.24);
    for (let index = 0; index < 5; index += 1) wanted.report("weapon");
    expect(wanted.state.level).toBe(5);
    expect(wanted.state.heat).toBeCloseTo(0.84);
  });

  it("cools off after the last shot and clears on arrest", () => {
    const wanted = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    wanted.report("weapon");
    wanted.step(13.9);
    expect(wanted.state.evading).toBe(false);
    wanted.step(0.2);
    expect(wanted.state.evading).toBe(true);
    expect(wanted.state.heat).toBeLessThan(0.12);
    wanted.clear();
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(blocksFastTravel(wanted.state)).toBe(false);
  });
});
