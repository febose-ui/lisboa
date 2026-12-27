import type { Vec3 } from "../contracts";
import { createCharacterRoster, type CharacterState } from "../gameplay/characters";
import type { CharactersSave } from "../gameplay/save";
import { LocomotionAnimator } from "../player/animation";
import type { PlayerCast } from "../player/cast";
import { applyPlayerPose } from "../player/rig";
import { CHARACTERS, CHARACTER_IDS, type CharacterId } from "../player/roster";
import { createCharacterWheel } from "../ui/hud/character-wheel";
import type { VehicleHandle } from "../vehicles";
import { groundLanding } from "./ground-landing";
import { parked, type GameRuntime } from "./runtime";
import { coverTravel } from "./travel-reveal";

/** Beyond this the destination's streets may not be loaded, so travel under the veil. */
const NEARBY_M = 90;
/** Bystanders are full player bodies, so they are only drawn close up. */
const BYSTANDER_M = 45;
const AT_REST = {
  speed: 0,
  sprinting: false,
  grounded: true,
  verticalSpeed: 0,
  sliding: false,
  climbing: false,
  landed: false,
} as const;

interface Hooks {
  readonly selectMotor: (car: VehicleHandle) => void;
  readonly menuActive: () => boolean;
  /** Photo mode, the city view and other views that are not the player's. */
  readonly away: () => boolean;
  /** Before the old character lets go: put weapons away. */
  readonly onLeave: () => void;
}

/**
 * Rui, Amélia and Inês. One player controller serves all three: switching
 * stores where the current one is, moves the controller to the next one and
 * changes the body. Everyone else in the game keeps talking to "the player".
 */
export function createCharacters(runtime: GameRuntime & { cast: PlayerCast }, hooks: Hooks) {
  const {
    play,
    game,
    tr,
    flash,
    scene,
    heading,
    player,
    walker,
    chase,
    animator,
    cast,
    streamer,
    terrain,
    landmarks,
    missions,
    interiors,
    roadMap,
    motorPool,
    motors,
    owned,
    software,
    inputSource,
    setGamePaused,
  } = runtime;
  const homes = CHARACTERS.map(({ id, home }) => ({
    id,
    position: home ? { x: home.x, y: 0, z: home.z } : player.state.position,
    heading: home?.heading ?? heading,
  }));
  const roster = createCharacterRoster(homes);
  /** Homes are map points; the first visit finds clear ground beside them. */
  const unsettled = new Set<CharacterId>(CHARACTERS.filter((c) => c.home).map((c) => c.id));
  const animators = new Map(CHARACTER_IDS.map((id) => [id, new LocomotionAnimator()]));
  /** A borrowed car is cleared away once its driver is far off; this brings it back. */
  const borrowed = new Map<
    CharacterId,
    { id: string; type: VehicleHandle["type"]; colour?: number; sedan?: boolean }
  >();
  let changing = false;

  const near = (p: Vec3, metres: number) => {
    const at = here().position;
    return Math.hypot(at.x - p.x, at.z - p.z) < metres;
  };
  function here() {
    const car = play.vehicle.state.driverId === "player" ? play.vehicle : undefined;
    return {
      car,
      position: car
        ? (play.motor?.pose.groundPosition ?? car.state.position)
        : (runtime.visit?.exit ?? player.state.position),
      heading: car ? car.state.heading : player.state.heading,
    };
  }
  /** Copies the live player into the roster. On a tram that is where they boarded. */
  function sync() {
    if (changing) return;
    const { car, position, heading } = here();
    roster.updateActive(position, heading, { id: car?.state.id ?? null, inVehicle: Boolean(car) });
  }

  function refusal(): string | undefined {
    if ((missions?.wanted.level ?? 0) > 0)
      return tr("Lose the police first", "Despiste primeiro a polícia");
    if (missions?.snapshot.mission.status === "active")
      return tr("Finish or abandon the mission first", "Termine ou abandone primeiro a missão");
    if (
      changing ||
      play.travelling ||
      play.ride ||
      play.ridingBica ||
      play.autopilot ||
      interiors?.inside ||
      runtime.visit?.state.active ||
      interiors?.busy ||
      walker?.motion.climbing ||
      walker?.motion.action === "knockdown" ||
      hooks.away()
    )
      return tr("Not right now", "Agora não");
    return undefined;
  }
  function allowed() {
    const reason = refusal();
    if (reason) flash(reason);
    return !reason;
  }

  /** The car a character left, put back if traffic or another trip has taken it away. */
  function findCar(state: CharacterState): VehicleHandle | undefined {
    if (!state.vehicleId || !motorPool || !motors) return undefined;
    let car = motorPool.get(state.vehicleId);
    const lost = borrowed.get(state.id);
    if ((!car || car.disposed) && lost?.id === state.vehicleId) {
      const id = `${state.id}-car`;
      const old = owned.get(id);
      if (old) {
        scene.remove(old.visual.group);
        old.visual.dispose();
        motorPool.despawn(id);
        owned.delete(id);
      }
      const handle = motorPool.spawn({
        id,
        type: lost.type,
        position: state.position,
        heading: state.heading,
      });
      const visual = motors.createVehicleVisual(lost.type, {
        castShadow: !software,
        sedan: lost.sedan,
      });
      if (lost.colour !== undefined) visual.setPaint?.(lost.colour);
      scene.add(visual.group);
      owned.set(id, { handle, visual });
      borrowed.delete(state.id);
      car = handle;
    }
    return car && !car.disposed && !car.state.driverId && car.state.integrity > 0 ? car : undefined;
  }

  /** Moves the player into `id`'s shoes. The roster already says who and where. */
  async function become(id: CharacterId) {
    const state = roster.get(id)!;
    const distant =
      !near(state.position, NEARBY_M) ||
      terrain.getHeightAt(state.position.x, state.position.z) === undefined;
    const before = here();
    changing = play.travelling = true;
    const veil = distant ? coverTravel(runtime) : undefined;
    try {
      hooks.onLeave();
      // Their streets are about to unload; a car left awake would fall through.
      if (distant) for (const { handle } of owned.values()) handle.setActive(false);
      await cast.load();
      if (distant) await streamer.update(state.position);
      landmarks?.refresh(state.position);
      const landing = unsettled.has(id)
        ? groundLanding(runtime, state.position, state.heading, false)
        : { position: state.position, heading: state.heading };
      if (!landing) throw new Error(`No clear ground for ${id}`);
      if (before.car && play.motor) {
        play.vehicle.exit("player");
        play.motor.setInputs(parked);
      }
      const car = state.inVehicle ? findCar(state) : undefined;
      if (car) {
        const at = car.pose.groundPosition;
        if (Math.hypot(at.x - state.position.x, at.z - state.position.z) > 0.6)
          car.reset(state.position, state.heading);
        hooks.selectMotor(car);
        car.enter("player");
      } else player.teleport(landing.position, landing.heading);
      unsettled.delete(id);
      roster.set(id, {
        ...state,
        ...(car ? { vehicleId: car.id } : landing),
        inVehicle: Boolean(car),
      });
      play.lastStreamFocus = state.position;
      play.autopilot = undefined;
      cast.setActive(id);
      animator?.reset();
      if (chase) {
        chase.yaw = landing.heading;
        if (!car) chase.snap(player.state);
      }
      publish();
      wheel.announce();
      await veil?.reveal();
    } catch (error) {
      veil?.cancel();
      throw error;
    } finally {
      changing = play.travelling = false;
    }
  }

  async function switchTo(id: CharacterId) {
    if (id === roster.activeId || !allowed()) return false;
    sync();
    const from = roster.activeId;
    const { car } = here();
    if (car && play.motor && !owned.has(car.state.id))
      borrowed.set(from, {
        id: car.state.id,
        type: play.motor.type,
        colour: play.motorVisual?.paintColour?.(),
        sedan: play.motorVisual?.sedan,
      });
    if (!roster.switchTo(id, { wantedLevel: 0 }).ok) return false;
    try {
      await become(id);
    } catch (error) {
      console.warn("Character switch failed", error);
      roster.switchTo(from, { wantedLevel: 0 });
      flash(tr("Could not get there", "Não foi possível lá chegar"));
      return false;
    }
    missions?.autosave();
    return true;
  }

  let paused = false;
  const wheel = createCharacterWheel(game, {
    tr,
    active: () => roster.activeId,
    covered: () =>
      hooks.menuActive() || Boolean(roadMap?.keyboardOwned) || (!paused && !!inputSource?.paused),
    allowed,
    choose: (id) => void switchTo(id),
    onOpen(open) {
      paused = open;
      if (open) hooks.onLeave();
      setGamePaused(open);
    },
  });

  function comeOut() {
    runtime.visit?.leave();
    if (interiors?.inside) interiors.leave();
  }

  missions?.setCast({
    comeOut,
    riding: () => Boolean(play.ride || play.ridingBica),
    save() {
      sync();
      return roster.save();
    },
    load(value: CharactersSave) {
      if (changing || play.ride || play.ridingBica || play.travelling) return;
      if (!roster.load(value).ok) return;
      comeOut();
      unsettled.clear();
      void become(roster.activeId).catch((error: unknown) => {
        console.warn("Saved position unavailable", error);
        roster.switchTo(cast.activeId, { wantedLevel: 0 });
      });
    },
    reset() {
      roster.reset(homes);
      borrowed.clear();
      for (const { id, home } of CHARACTERS) if (home) unsettled.add(id);
      cast.setActive(roster.activeId);
      publish();
    },
    /** The story follows Rui; jobs and side activities are for anyone. */
    leads: () => roster.activeId === "rui",
  });

  let published = "";
  function publish() {
    if (game.dataset.character !== roster.activeId) game.dataset.character = roster.activeId;
    const states = JSON.stringify(roster.save());
    if (states !== published) game.dataset.characterStates = published = states;
  }
  publish();

  let sincePublish = 0;
  return {
    wheel,
    switchTo,
    /** Stands the other two where they were left, breathing. */
    update(delta: number) {
      sincePublish += delta;
      if (sincePublish > 0.25) {
        sincePublish = 0;
        sync();
        publish();
      }
      for (const id of CHARACTER_IDS) {
        if (id === cast.activeId) continue;
        const state = roster.get(id)!;
        const close = !state.inVehicle && near(state.position, BYSTANDER_M);
        const body = cast.member(id);
        if (!close || changing) {
          if (body) body.group.visible = false;
          continue;
        }
        if (!body) {
          void cast.load();
          continue;
        }
        if (unsettled.has(id)) {
          if (terrain.getHeightAt(state.position.x, state.position.z) === undefined) continue;
          const spot = groundLanding(runtime, state.position, state.heading, false);
          if (!spot) continue;
          unsettled.delete(id);
          roster.set(id, { ...state, ...spot });
          continue;
        }
        const animator = animators.get(id)!;
        animator.update(delta, AT_REST);
        applyPlayerPose(body, animator.state);
        body.group.position.copy(state.position);
        body.group.rotation.y = state.heading;
        body.group.visible = true;
      }
    },
    get activeId() {
      return roster.activeId;
    },
    get states() {
      sync();
      return roster.states;
    },
    get changing() {
      return changing;
    },
  };
}

export type Characters = ReturnType<typeof createCharacters>;
