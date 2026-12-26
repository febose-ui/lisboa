import type { RideHumKind } from "../audio";
import type { MissionState, Vec3 } from "../contracts";
import type { AudioCueName } from "../audio";
import type { GameRuntime } from "./runtime";

export interface MissionCueState {
  readonly status: MissionState["status"];
  readonly missionId?: string;
  readonly objectiveIndex?: number;
}

/** The chime for a mission change, if it is one the player should hear. */
export function missionCue(
  previous: MissionCueState,
  next: MissionCueState,
): AudioCueName | undefined {
  if (next.status === "active") {
    if (previous.status !== "active" || previous.missionId !== next.missionId)
      return "mission-start";
    return (next.objectiveIndex ?? 0) > (previous.objectiveIndex ?? 0) ? "objective" : undefined;
  }
  if (previous.status !== "active") return undefined;
  if (next.status === "completed") return "mission-complete";
  return next.status === "failed" ? "mission-failed" : undefined;
}

/** A cue asked for while a menu holds the audio is worth playing for this long. */
const PENDING_MS = 2500;
/** Open to the air, so getting in or out has no door to slam. */
const DOORLESS = new Set(["motorbike", "tuktuk"]);

/**
 * Turns game events into the short feedback sounds. It only listens: nothing
 * here changes the simulation, and with sound off it plays nothing.
 */
export function createAudioCues(runtime: GameRuntime) {
  const { audio, events, play, game, interiors, bica, missions } = runtime;
  let queue: { name: AudioCueName; until: number; gain: number; position?: Vec3 }[] = [];
  let mission: MissionCueState = { status: "inactive" };
  let outcome: string | undefined;
  let place: string | undefined;
  let rideLabel: string | undefined;
  let rideOpen = false;
  let rideHadDoors = false;
  let liftMoving = false;
  let aboardBica = false;
  let bicaOpen: boolean | undefined;
  let money: number | undefined;

  function cue(name: AudioCueName, gain = 1, position?: Vec3) {
    queue.push({ name, gain, position, until: performance.now() + PENDING_MS });
  }

  events.on("mission:change", (next) => {
    const name = missionCue(mission, next);
    mission = next;
    if (name) cue(name);
  });
  for (const change of ["vehicle:enter", "vehicle:exit"] as const)
    events.on(change, ({ actorId }) => {
      if (actorId === "player" && !DOORLESS.has(play.vehicle.state.type)) cue("door");
    });
  game.addEventListener("lisboa:photo", () => cue("photo"));
  // Menus pause the sound, so only buttons used during play can click.
  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (button && !button.closest("#sound-controls") && audio?.enabled) audio.cue("ui-click", 0.8);
  });

  function sample(position: Vec3) {
    const kind = game.dataset.outcome;
    if (kind !== outcome) {
      outcome = kind;
      if (kind === "detained") cue("busted");
    }
    const inside = interiors?.inside?.place;
    const visit = runtime.visit;
    const id =
      visit?.state.state === "inside"
        ? (visit.state.id ?? undefined)
        : inside && inside.kind !== "garage"
          ? inside.id
          : undefined;
    if (id !== place) {
      place = id;
      cue("door", 0.8);
    }
    if (Boolean(visit?.moving) !== liftMoving) {
      liftMoving = Boolean(visit?.moving);
      if (!liftMoving) cue("lift-ding");
      cue("lift-doors");
    }
    const { ride } = play;
    const doors = ride && ride.kind !== "ferry";
    if (ride?.label !== rideLabel) {
      if (doors || (!ride && rideHadDoors)) cue("tram-door");
    } else if (doors && ride.canAlight !== rideOpen) cue("tram-door", 0.85);
    rideLabel = ride?.label;
    rideHadDoors = Boolean(doors);
    rideOpen = Boolean(ride?.canAlight);
    const open = bica?.state.doorOpen;
    if (play.ridingBica !== aboardBica) cue("tram-door");
    else if (bica && bicaOpen !== undefined && open !== bicaOpen) {
      const at = bica.state.position;
      if (Math.hypot(at.x - position.x, at.z - position.z) < 40) cue("tram-door", 0.8, at);
    }
    aboardBica = play.ridingBica;
    bicaOpen = open;
    // Tiles, tips and purchases: anything that moves money outside a mission's end.
    const balance = missions?.snapshot.moneyEur;
    if (balance !== money) {
      if (money !== undefined && !kind && !queue.some(({ name }) => name.startsWith("mission")))
        cue("ui-confirm", 0.8);
      money = balance;
    }
  }

  return {
    /** What the player is riding in, for the continuous hum. */
    get ride(): { kind: RideHumKind; speedMps: number } | undefined {
      if (runtime.visit?.moving) {
        const t = runtime.visit.state.liftT;
        return { kind: "lift", speedMps: 6 * Math.sin(Math.PI * t) };
      }
      if (play.ridingBica && bica) return { kind: "funicular", speedMps: bica.state.speedMps };
      return play.ride && { kind: play.ride.kind, speedMps: play.ride.speedMps };
    },
    update(now: number, position: Vec3) {
      sample(position);
      if (!queue.length) return;
      queue = queue.filter(({ until }) => until > now);
      if (!audio?.enabled) return;
      // An arrest fails the mission too; one sound is enough.
      const arrested = queue.some(({ name }) => name === "busted");
      for (const { name, gain, position: at } of queue)
        if (!(arrested && name === "mission-failed")) audio.cue(name, gain, at);
      queue = [];
    },
  };
}
