import { Vector3 } from "three";
import type { Vec3 } from "../contracts";
import { gameplayCode, keyName } from "../player/controls";
import type { PlayerRig } from "../player/rig";
import { createWeaponHud, type WeaponCommand } from "../ui/hud/weapon-hud";
import { createWeaponSystem, WEAPONS, type WeaponId, type WeaponShot } from "../weapons";
import { firstBody, spreadDirection, strafe } from "../weapons/aim";
import { createWeaponView } from "../weapons/view";
import { createFlashLimiter, reducedFlashing } from "./photosensitivity";
import type { GameRuntime } from "./runtime";
import { createVehicleGunfire } from "./vehicle-gunfire";

/** How far a shot sends people running, and how often it can do so. */
const STARTLE_M = 34;
const REPORT_SECONDS = 1.2;
/** The weapon stays up this long after a shot from the hip. */
const STAY_UP_SECONDS = 0.9;
const HINT_SECONDS = 7;

/**
 * The player's two weapons on foot: keys, mouse and touch, the hold pose, what
 * a shot hits and who hears it. Heat goes through the police response, so a
 * shot nobody hears costs nothing.
 */
export async function createWeapons(
  runtime: GameRuntime & { rig: PlayerRig },
  menuActive: () => boolean,
) {
  const {
    play,
    game,
    tr,
    scene,
    camera,
    renderer,
    physics,
    player,
    walker,
    chase,
    rig,
    audio,
    crowd,
    officers,
    police,
    events,
    traffic,
  } = runtime;
  const { Ray, QueryFilterFlags } = await import("@dimforge/rapier3d");
  const cars = createVehicleGunfire(runtime);
  const system = createWeaponSystem();
  const view = createWeaponView(scene);
  const canvas = renderer.domElement;
  const flashes = createFlashLimiter();
  const held = {
    mouseFire: false,
    mouseAim: false,
    touchFire: false,
    touchAim: false,
    keyFire: false,
    keyAim: false,
  };
  const stats = { shots: 0, flashes: 0, impacts: 0, struck: 0, startled: 0, reported: 0 };
  let active = false;
  let drawn = 0;
  let raise = 0;
  let stayUp = 0;
  let sinceReport = Infinity;
  let sinceVandalism = Infinity;
  let hintLeft = HINT_SECONDS;
  let clock = 0;
  let requestingLock = false;
  let backward = false;
  let reloading = false;
  let lastShot:
    | {
        weapon: WeaponId;
        hit: boolean;
        distance: number;
        struck: string | undefined;
        part: string | undefined;
      }
    | undefined;
  const eye = new Vector3();
  const look = new Vector3();
  const aimPoint = new Vector3();
  const direction = new Vector3(0, 0, -1);
  const normal = new Vector3();

  function release() {
    held.mouseFire = held.mouseAim = held.touchFire = held.touchAim = false;
    held.keyAim = held.keyFire = false;
    releasePointer();
    stayUp = 0;
  }
  function lock() {
    if (requestingLock || document.pointerLockElement || !canvas.requestPointerLock) return;
    // Refused without a gesture, or straight after Escape: dragging still looks.
    requestingLock = true;
    void Promise.resolve(canvas.requestPointerLock())
      .catch(() => undefined)
      .finally(() => {
        requestingLock = false;
      });
  }
  function releasePointer() {
    if (!held.mouseAim && !held.mouseFire && document.pointerLockElement === canvas)
      document.exitPointerLock();
  }
  function stow() {
    release();
    return system.stow();
  }
  /** Draws `id`, or puts it away when it is already in hand. */
  function toggle(id: WeaponId) {
    if (!active) return false;
    const { drawn: out, active: current } = system.state;
    if (out && current === id) return stow();
    if (walker?.motion.action === "cover") walker.toggleCover();
    hintLeft = HINT_SECONDS;
    if (current === id) system.draw();
    else system.select(id);
    return true;
  }

  /**
   * What a ray from `from` meets first: a wall, the ground, a car or a person.
   * A `rough` ray takes each car as a box, which is enough to point a weapon.
   */
  function cast(from: Vec3, along: Vec3, range: number, rough = false) {
    const ray = new Ray(from, along);
    // The only dynamic bodies are cars, which are met by their drawn shape.
    const solid = physics.castRayAndGetNormal(ray, range, true, QueryFilterFlags.EXCLUDE_DYNAMIC);
    const wall = solid?.timeOfImpact ?? range;
    const car = rough ? undefined : cars.find(from, along, wall);
    const distance = (rough ? cars.distance(from, along, wall) : car?.strike.distance) ?? wall;
    function* people() {
      for (const { state } of officers?.officers ?? [])
        if (state.activity !== "stumble")
          yield { id: state.id, position: state.position, officer: true };
      for (const { state } of crowd?.agents() ?? [])
        if (state.activity !== "ride" && state.activity !== "stumble")
          yield { id: state.id, position: state.position, officer: false };
    }
    const person = firstBody(from, along, distance, people());
    return {
      distance: person?.distance ?? distance,
      normal: person || car ? undefined : solid?.normal,
      fixed: !solid?.collider.parent()?.isKinematic(),
      person: person?.body,
      car: person ? undefined : car,
    };
  }

  /** The view ray starts level with the player, so nothing behind them is in the way. */
  function findAim(view: Vec3, range: number, rough = false) {
    camera.getWorldPosition(eye);
    const p = player.state.position;
    const skip = Math.max(
      0,
      (p.x - eye.x) * view.x + (p.y + 1.4 - eye.y) * view.y + (p.z - eye.z) * view.z + 0.35,
    );
    const from = eye.clone().addScaledVector(look.set(view.x, view.y, view.z), skip);
    return from.addScaledVector(look, cast(from, view, range, rough).distance);
  }

  function shoot(shot: WeaponShot) {
    const spec = WEAPONS[shot.weapon];
    const p = player.state.position;
    const along = spreadDirection(camera.getWorldDirection(look), shot.spreadRadians, Math.random);
    const goal = findAim(along, spec.rangeM);
    // Fire from the chest towards that point, so a corner the camera sees past still stops it.
    const from = new Vector3(p.x, p.y + 1.35, p.z);
    direction.subVectors(goal, from).normalize();
    const hit = cast(from, direction, spec.rangeM);
    const landed = hit.distance < spec.rangeM;
    let sound: "shatter" | "burst" | undefined;
    const end = from.clone().addScaledVector(direction, hit.distance);
    const muzzle = view.muzzle(shot.weapon);
    view.tracer(muzzle, end, spec.tracerColor);
    if (!reducedFlashing() && flashes.allow(clock)) {
      view.flash(muzzle, direction, spec.muzzleColor);
      stats.flashes++;
    }
    if (hit.person) {
      // The existing knock: a stagger, a scare and an assault report. Nobody dies.
      const heading = Math.atan2(-direction.x, -direction.z);
      const at = hit.person.position;
      const close = {
        x: at.x + Math.sin(heading) * 0.6,
        y: at.y,
        z: at.z + Math.cos(heading) * 0.6,
      };
      const struck = (hit.person.officer ? officers : crowd)?.strike(close, heading);
      if (struck) {
        events.emit("pedestrian:struck", struck);
        stats.struck++;
      }
    } else if (hit.car) {
      const { strike, vehicle } = hit.car;
      const own = vehicle === play.motor;
      const effect = cars.hit(hit.car, spec);
      if (effect === "shatter" || effect === "burst") sound = effect;
      if (effect === "sparks") view.impact(strike.point, strike.normal, false);
      else if (effect === "crack") view.shards(strike.point, strike.normal, 5, 0.04);
      else if (effect === "shatter") view.shards(strike.point, strike.normal, 22, 0.3);
      else if (effect === "burst") view.blast(strike.point, strike.normal);
      stats.impacts++;
      if (!own && sinceVandalism >= REPORT_SECONDS) {
        sinceVandalism = 0;
        police?.report(vehicle.type === "police" ? "assault" : "vandalism", p);
      }
    } else if (hit.normal) {
      normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      view.impact(end, normal);
      if (hit.fixed) view.chip(end, normal);
      stats.impacts++;
    }
    if (chase && document.documentElement.dataset.cameraShake !== "false")
      chase.look((Math.random() * 2 - 1) * shot.recoilKick * 0.2, -shot.recoilKick * 0.32);
    audio?.gunshot({ x: p.x, y: p.y + 1.4, z: p.z }, shot.weapon, sound);
    // A burst is one incident: the crowd and the police react about once a second.
    if (sinceReport >= REPORT_SECONDS) {
      sinceReport = 0;
      if (police?.report("gunfire", p)) stats.reported++;
      stats.startled += crowd?.startle(p, STARTLE_M) ?? 0;
      traffic?.startle(p, STARTLE_M);
    }
    stats.shots++;
    stayUp = STAY_UP_SECONDS;
    lastShot = {
      weapon: shot.weapon,
      hit: landed,
      distance: hit.distance,
      struck: hit.person?.id ?? hit.car?.vehicle.id,
      part: hit.car?.strike.part,
    };
  }

  function fire() {
    if (!active || walker?.motion.action || walker?.motion.climbing) return false;
    const { fired, shot } = system.fire();
    if (fired && shot) shoot(shot);
    return fired;
  }

  function command(name: WeaponCommand, pressed: boolean) {
    if (name === "fire") {
      held.touchFire = pressed;
      if (pressed) fire();
    } else if (pressed && active) {
      if (name === "draw") toggle(system.state.active);
      else if (name === "switch") system.next();
      else if (name === "reload") system.reload();
      else if (system.state.drawn) held.touchAim = !held.touchAim;
    }
  }
  const hud = createWeaponHud(game, {
    tr,
    keys: () => {
      const pt = tr("en", "pt") === "pt";
      return { reload: keyName("KeyR", pt), stow: keyName("KeyQ", pt) };
    },
    onCommand: command,
  });

  canvas.addEventListener("mousedown", (event) => {
    if (!active || !system.state.drawn || menuActive()) return;
    if (event.button === 0) {
      held.mouseFire = true;
      fire();
    } else if (event.button === 2) held.mouseAim = true;
    else return;
    lock();
  });
  window.addEventListener("mouseup", (event) => {
    if (event.button === 0) held.mouseFire = false;
    if (event.button === 2) held.mouseAim = false;
    releasePointer();
  });
  window.addEventListener("keyup", (event) => {
    const code = gameplayCode(event.code);
    if (code === "KeyU") held.keyFire = false;
    if (code === "KeyY") held.keyAim = false;
  });
  window.addEventListener("blur", release);
  document.addEventListener("pointerlockchange", releasePointer);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) release();
  });

  const api = {
    get state() {
      return system.state;
    },
    get stats() {
      return { ...stats, cars: { ...cars.stats } };
    },
    get lastShot() {
      return lastShot;
    },
    /** Legs walk backwards while the body faces the target. */
    get backward() {
      return backward;
    },
    /** 1 and 2 draw, change or put away; R reloads and Q puts away while armed. */
    key(code: string) {
      if (!active) return false;
      if (code === "Digit1" || code === "Digit2") {
        toggle(code === "Digit1" ? "brisa" : "nortada");
        return true;
      }
      if (!system.state.drawn) return false;
      if (code === "KeyU") {
        held.keyFire = true;
        fire();
        return true;
      }
      if (code === "KeyY") {
        held.keyAim = true;
        return true;
      }
      if (code === "KeyR") {
        system.reload();
        return true;
      }
      if (code === "KeyQ") return stow();
      // Cover, jumping onto a tram or getting in a car all need free hands.
      if (code === "KeyX") stow();
      return false;
    },
    toggle,
    fire,
    aim(value: boolean) {
      held.touchAim = value;
    },
    reload: () => system.reload(),
    /** Puts everything away at once: a menu, a door, a car or another character. */
    holster() {
      if (active || drawn > 0 || system.state.drawn) {
        stow();
        active = false;
        drawn = raise = 0;
        reloading = false;
        play.aimHeld = false;
        walker?.setFacing(null);
        view.hide();
        hud.render(system.state, system.spec, false, false);
      }
    },
    /** Runs after the walking pose, which it then bends round the weapon. */
    update(delta: number, usable: boolean) {
      if (!usable) {
        api.holster();
        view.update(delta);
        return;
      }
      active = true;
      clock += delta;
      sinceReport += delta;
      sinceVandalism += delta;
      const down = walker?.motion.action === "knockdown";
      if (down && system.state.drawn) stow();
      system.setAiming(held.mouseAim || held.touchAim || held.keyAim);
      const heldFire =
        (held.mouseFire || held.touchFire || held.keyFire) &&
        !walker?.motion.action &&
        !walker?.motion.climbing;
      const { shot } = system.step(delta, heldFire);
      if (shot) shoot(shot);
      const state = system.state;
      if (state.reloading && !reloading) audio?.cue("reload");
      reloading = state.reloading;
      stayUp = Math.max(0, stayUp - delta);
      const up = state.drawn && !state.reloading && (state.aiming || stayUp > 0);
      play.aimHeld = (held.touchAim || held.keyAim) && state.drawn;
      drawn += (Number(state.drawn) - drawn) * (1 - Math.exp(-16 * delta));
      if (Math.abs(Number(state.drawn) - drawn) < 0.02) drawn = Number(state.drawn);
      raise += (Number(up) - raise) * (1 - Math.exp(-18 * delta));
      walker?.setFacing(up && chase ? chase.yaw : null);
      const { velocity, heading } = player.state;
      const step = up ? strafe(heading, velocity.x, velocity.z) : { twist: 0, backward: false };
      backward = step.backward;
      const climbing = walker?.motion.climbing || walker?.motion.sliding;
      if (drawn > 0 && !climbing) {
        rig.parts.hips.rotation.y = step.twist;
        rig.parts.torso.rotation.y = rig.parts.torso.rotation.y * 0.4 - step.twist;
        const p = rig.group.position;
        aimPoint.copy(findAim(camera.getWorldDirection(look), WEAPONS[state.active].rangeM, true));
        direction.set(aimPoint.x - p.x, aimPoint.y - (p.y + 1.35), aimPoint.z - p.z);
        // Too close to line up on: point where the camera looks instead.
        if (direction.lengthSq() < 1.5) camera.getWorldDirection(direction);
        view.pose(rig.parts, state.active, {
          raise,
          drawn,
          recoil: state.recoil,
          reload: state.reloadProgress,
          direction: direction.normalize(),
        });
      } else view.hide();
      view.update(delta);
      if (state.drawn) hintLeft = Math.max(0, hintLeft - delta);
      hud.render(state, system.spec, true, hintLeft > 0);
    },
  };
  return api;
}

export type Weapons = Awaited<ReturnType<typeof createWeapons>>;
