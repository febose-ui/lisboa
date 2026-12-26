/**
 * Stylized, original weapons for the on-foot player. The names, models and
 * sounds are fictional and made for LISBOA; no real firearm or brand is
 * depicted. This module is pure state so aim, fire, reload, recoil and ammo
 * can be unit tested without a renderer or audio device.
 */

export type WeaponId = "brisa" | "nortada";

export interface WeaponSpec {
  readonly id: WeaponId;
  readonly name: string;
  readonly magazineSize: number;
  readonly fireIntervalSeconds: number;
  readonly reloadSeconds: number;
  readonly spreadRadians: number;
  readonly aimSpreadRadians: number;
  readonly recoilKick: number;
  readonly recoilRecoveryPerSecond: number;
  readonly rangeM: number;
  /** Integrity a hit on plain bodywork takes off a car. */
  readonly panelDamage: number;
  readonly automatic: boolean;
  readonly tracerColor: number;
  readonly muzzleColor: number;
}

export const WEAPONS: Readonly<Record<WeaponId, WeaponSpec>> = {
  brisa: {
    id: "brisa",
    name: "Brisa P-9",
    magazineSize: 12,
    fireIntervalSeconds: 0.28,
    reloadSeconds: 1.15,
    spreadRadians: 0.018,
    aimSpreadRadians: 0.006,
    recoilKick: 0.035,
    recoilRecoveryPerSecond: 1.6,
    rangeM: 90,
    panelDamage: 0.02,
    automatic: false,
    tracerColor: 0xffd27a,
    muzzleColor: 0xffe2a8,
  },
  nortada: {
    id: "nortada",
    name: "Nortada C-4",
    magazineSize: 24,
    fireIntervalSeconds: 0.11,
    reloadSeconds: 1.6,
    spreadRadians: 0.028,
    aimSpreadRadians: 0.009,
    recoilKick: 0.05,
    recoilRecoveryPerSecond: 1.9,
    rangeM: 120,
    panelDamage: 0.026,
    automatic: true,
    tracerColor: 0x8fe8ff,
    muzzleColor: 0xc8f4ff,
  },
};

export const WEAPON_IDS: readonly WeaponId[] = ["brisa", "nortada"];

export interface WeaponShot {
  readonly weapon: WeaponId;
  readonly spreadRadians: number;
  readonly recoilKick: number;
}

export interface WeaponState {
  readonly drawn: boolean;
  readonly active: WeaponId;
  readonly ammo: Readonly<Record<WeaponId, number>>;
  readonly reloading: boolean;
  readonly reloadRemaining: number;
  readonly reloadProgress: number;
  readonly aiming: boolean;
  readonly aim: number;
  readonly cooldown: number;
  readonly recoil: number;
  readonly shotsFired: number;
  readonly reloads: number;
}

export type FireFailure = "stowed" | "reloading" | "cooldown" | "empty";

export interface FireResult {
  readonly fired: boolean;
  readonly reason?: FireFailure;
  readonly shot?: WeaponShot;
  readonly startedReload?: boolean;
}

export interface WeaponStep {
  readonly reloaded: boolean;
  readonly shot?: WeaponShot;
}

export interface WeaponSystem {
  readonly state: WeaponState;
  readonly spec: WeaponSpec;
  draw(): boolean;
  stow(): boolean;
  toggleDraw(): boolean;
  select(id: WeaponId): boolean;
  next(): WeaponId;
  setAiming(aiming: boolean): void;
  fire(): FireResult;
  reload(): boolean;
  step(deltaSeconds: number, triggerHeld?: boolean): WeaponStep;
  refill(): void;
  reset(): void;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function isWeaponId(value: string): value is WeaponId {
  return value === "brisa" || value === "nortada";
}

function fullAmmo(): Record<WeaponId, number> {
  return {
    brisa: WEAPONS.brisa.magazineSize,
    nortada: WEAPONS.nortada.magazineSize,
  };
}

export function createWeaponSystem(initial: WeaponId = "brisa"): WeaponSystem {
  let drawn = false;
  let active: WeaponId = initial;
  let ammo = fullAmmo();
  let reloading = false;
  let reloadRemaining = 0;
  let aiming = false;
  let aim = 0;
  let cooldown = 0;
  let recoil = 0;
  let shotsFired = 0;
  let reloads = 0;

  const specFor = (id: WeaponId): WeaponSpec => WEAPONS[id];

  function snapshot(): WeaponState {
    const spec = specFor(active);
    return {
      drawn,
      active,
      ammo: { ...ammo },
      reloading,
      reloadRemaining,
      reloadProgress: reloading ? clamp(1 - reloadRemaining / spec.reloadSeconds, 0, 1) : 0,
      aiming,
      aim,
      cooldown,
      recoil,
      shotsFired,
      reloads,
    };
  }

  function cancelReload(): void {
    reloading = false;
    reloadRemaining = 0;
  }

  function startReload(): boolean {
    const spec = specFor(active);
    if (!drawn || reloading || ammo[active] >= spec.magazineSize) return false;
    reloading = true;
    reloadRemaining = spec.reloadSeconds;
    aiming = false;
    return true;
  }

  function draw(): boolean {
    if (drawn) return false;
    drawn = true;
    return true;
  }

  function stow(): boolean {
    if (!drawn) return false;
    drawn = false;
    aiming = false;
    aim = 0;
    cancelReload();
    return true;
  }

  function toggleDraw(): boolean {
    return drawn ? stow() : draw();
  }

  function select(id: WeaponId): boolean {
    if (!isWeaponId(id) || id === active) return false;
    active = id;
    drawn = true;
    aiming = false;
    aim = 0;
    cancelReload();
    return true;
  }

  function next(): WeaponId {
    const index = WEAPON_IDS.indexOf(active);
    const nextId = WEAPON_IDS[(index + 1) % WEAPON_IDS.length] ?? "brisa";
    select(nextId);
    return active;
  }

  function setAiming(value: boolean): void {
    aiming = Boolean(value) && drawn && !reloading;
  }

  function fire(): FireResult {
    if (!drawn) return { fired: false, reason: "stowed" };
    if (reloading) return { fired: false, reason: "reloading" };
    if (cooldown > 0) return { fired: false, reason: "cooldown" };
    const spec = specFor(active);
    if (ammo[active] <= 0) {
      const startedReload = startReload();
      return { fired: false, reason: "empty", startedReload };
    }
    ammo = { ...ammo, [active]: ammo[active] - 1 };
    cooldown = spec.fireIntervalSeconds;
    recoil = Math.min(1, recoil + spec.recoilKick * 12);
    shotsFired += 1;
    return {
      fired: true,
      shot: {
        weapon: active,
        spreadRadians: aiming ? spec.aimSpreadRadians : spec.spreadRadians,
        recoilKick: spec.recoilKick,
      },
    };
  }

  function reload(): boolean {
    return startReload();
  }

  function step(deltaSeconds: number, triggerHeld = false): WeaponStep {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return { reloaded: false };
    const dt = deltaSeconds;
    const spec = specFor(active);
    const remaining = Math.max(cooldown, reloadRemaining);
    cooldown = Math.max(0, cooldown - dt);
    recoil = Math.max(0, recoil - spec.recoilRecoveryPerSecond * dt);
    const targetAim = aiming ? 1 : 0;
    aim = clamp(aim + (targetAim - aim) * Math.min(1, dt * 12), 0, 1);
    let reloaded = false;
    if (reloading) {
      reloadRemaining = Math.max(0, reloadRemaining - dt);
      if (reloadRemaining === 0) {
        reloading = false;
        ammo = { ...ammo, [active]: spec.magazineSize };
        reloads += 1;
        reloaded = true;
      }
    }
    if (triggerHeld && spec.automatic && drawn && !reloading && !cooldown) {
      const { shot } = fire();
      if (shot) {
        if (remaining > 0) cooldown = Math.max(0, cooldown - (dt - remaining));
        return { reloaded, shot };
      }
    }
    return { reloaded };
  }

  function refill(): void {
    ammo = fullAmmo();
    cancelReload();
  }

  function reset(): void {
    drawn = false;
    active = initial;
    ammo = fullAmmo();
    cancelReload();
    aiming = false;
    aim = 0;
    cooldown = 0;
    recoil = 0;
    shotsFired = 0;
    reloads = 0;
  }

  return {
    get state() {
      return snapshot();
    },
    get spec() {
      return specFor(active);
    },
    draw,
    stow,
    toggleDraw,
    select,
    next,
    setAiming,
    fire,
    reload,
    step,
    refill,
    reset,
  };
}
