import type { Vec2, Vec3 } from "../../../contracts";

/**
 * Enterable landmark interiors: the pure state machine and placement rules.
 *
 * The three interiors are original procedural scenes. Jerónimos and the castle
 * live in a pocket 160 m above their landmark so the streamed city stays
 * focused on the landmark and the street is already loaded when the player
 * walks back out. Santa Justa rides the real tower to its upper walkway.
 */

export type InteriorId = "jeronimos" | "castelo" | "santa-justa";

export const INTERIOR_POCKET_HEIGHT = 160;
export const INTERIOR_FADE_SECONDS = 0.3;
export const INTERIOR_PROMPT_RADIUS = 3.6;
export const LIFT_UP_SECONDS = 6;
export const LIFT_DOWN_SECONDS = 5;

export interface LiftAnchor {
  readonly x: number;
  readonly z: number;
  readonly baseY: number;
  readonly topY: number;
  readonly topStand: Vec3;
  readonly topHeading: number;
  readonly cabinHeading: number;
  readonly walkway: {
    readonly minX: number;
    readonly maxX: number;
    readonly minZ: number;
    readonly maxZ: number;
  };
}

export interface InteriorAnchor {
  readonly id: InteriorId;
  readonly name: string;
  /** Street-side point where the prompt appears. */
  readonly entrance: Vec3;
  readonly entranceHeading: number;
  /** Where the player lands after leaving. */
  readonly exit: Vec3;
  readonly exitHeading: number;
  readonly groundY: number;
  readonly lift?: LiftAnchor;
}

export interface InteriorLayout {
  readonly halfX: number;
  readonly halfZ: number;
  readonly spawn: Vec2;
  readonly spawnHeading: number;
  readonly exitTrigger: Vec2;
  readonly exitRadius: number;
}

export const INTERIOR_LAYOUTS: Readonly<Record<"jeronimos" | "castelo", InteriorLayout>> = {
  jeronimos: {
    halfX: 15,
    halfZ: 9,
    spawn: { x: 0, z: 6.5 },
    spawnHeading: 0,
    exitTrigger: { x: 0, z: 8.2 },
    exitRadius: 1.5,
  },
  castelo: {
    halfX: 6.5,
    halfZ: 6.5,
    spawn: { x: 0, z: -4.2 },
    spawnHeading: Math.PI,
    exitTrigger: { x: 0, z: -6 },
    exitRadius: 1.5,
  },
};

export function interiorPocket(anchor: InteriorAnchor): Vec3 {
  return {
    x: anchor.entrance.x,
    y: anchor.groundY + INTERIOR_POCKET_HEIGHT,
    z: anchor.entrance.z,
  };
}

export function insideSpawn(anchor: InteriorAnchor): { position: Vec3; heading: number } {
  const layout = INTERIOR_LAYOUTS[anchor.id as "jeronimos" | "castelo"];
  const pocket = interiorPocket(anchor);
  return {
    position: { x: pocket.x + layout.spawn.x, y: pocket.y, z: pocket.z + layout.spawn.z },
    heading: layout.spawnHeading,
  };
}

export function insideExitTrigger(anchor: InteriorAnchor): Vec3 {
  const layout = INTERIOR_LAYOUTS[anchor.id as "jeronimos" | "castelo"];
  const pocket = interiorPocket(anchor);
  return {
    x: pocket.x + layout.exitTrigger.x,
    y: pocket.y,
    z: pocket.z + layout.exitTrigger.z,
  };
}

export function insideBounds(anchor: InteriorAnchor): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  const layout = INTERIOR_LAYOUTS[anchor.id as "jeronimos" | "castelo"];
  const pocket = interiorPocket(anchor);
  return {
    minX: pocket.x - layout.halfX,
    maxX: pocket.x + layout.halfX,
    minZ: pocket.z - layout.halfZ,
    maxZ: pocket.z + layout.halfZ,
  };
}

export function liftCabinPosition(lift: LiftAnchor, t: number): Vec3 {
  const eased = t * t * (3 - 2 * t);
  return { x: lift.x, y: lift.baseY + (lift.topY - lift.baseY) * eased, z: lift.z };
}

export type InteriorState =
  "outside" | "entering" | "inside" | "exiting" | "lift-riding" | "lift-top" | "lift-returning";

export interface InteriorPrompt {
  readonly action: "enter" | "exit" | "ride-up" | "ride-down";
  readonly id: InteriorId;
  readonly key: string;
  readonly text: string;
}

export interface InteriorEvent {
  readonly type: "teleport" | "place" | "enter" | "exit" | "enter-lift" | "lift-top" | "exit-lift";
  readonly id?: InteriorId;
  readonly position?: Vec3;
  readonly heading?: number;
}

export interface InteriorSnapshot {
  readonly state: InteriorState;
  readonly id: InteriorId | null;
  readonly busy: boolean;
  readonly active: boolean;
  readonly liftT: number;
  readonly floorY: number | null;
  readonly fade: number;
}

export interface InteriorStateMachine {
  readonly state: InteriorState;
  readonly id: InteriorId | null;
  readonly busy: boolean;
  readonly active: boolean;
  readonly liftT: number;
  readonly fade: number;
  readonly snapshot: InteriorSnapshot;
  nearby(position: Vec3): InteriorPrompt | undefined;
  interact(position: Vec3, heading: number): boolean;
  update(dt: number, position: Vec3): readonly InteriorEvent[];
  groundHeight(x: number, z: number): number | undefined;
  leave(): readonly InteriorEvent[];
  enter(id: InteriorId): boolean;
  reset(): void;
}

type Pending = "enter" | "exit" | "ride-up" | "ride-down" | null;

export function createInteriorState(
  anchors: () => readonly InteriorAnchor[],
): InteriorStateMachine {
  let state: InteriorState = "outside";
  let currentId: InteriorId | null = null;
  let currentAnchor: InteriorAnchor | undefined;
  let pending: Pending = null;
  let timer = 0;
  let liftT = 0;
  let fadeIn = 0;

  const findAnchor = (id: InteriorId) => anchors().find((anchor) => anchor.id === id);

  function isBusy() {
    return (
      state === "entering" ||
      state === "exiting" ||
      state === "lift-riding" ||
      state === "lift-returning"
    );
  }
  function isActive() {
    return state !== "outside";
  }

  function fade() {
    if (state === "entering" || state === "exiting")
      return Math.min(1, Math.max(0, timer / INTERIOR_FADE_SECONDS));
    return Math.min(1, Math.max(0, fadeIn / INTERIOR_FADE_SECONDS));
  }

  function floorY(): number | null {
    if (!currentAnchor) return null;
    if (currentId === "santa-justa") {
      const lift = currentAnchor.lift;
      if (!lift) return null;
      if (state === "lift-top") return lift.topY;
      if (state === "lift-riding" || state === "lift-returning")
        return liftCabinPosition(lift, liftT).y;
      return null;
    }
    if (state === "inside" || state === "exiting") return interiorPocket(currentAnchor).y;
    return null;
  }

  function nearby(position: Vec3): InteriorPrompt | undefined {
    if (state === "outside") {
      let best: { prompt: InteriorPrompt; distance: number } | undefined;
      for (const anchor of anchors()) {
        if (anchor.id === "santa-justa" && !anchor.lift) continue;
        const distance = Math.hypot(position.x - anchor.entrance.x, position.z - anchor.entrance.z);
        if (distance > INTERIOR_PROMPT_RADIUS) continue;
        if (Math.abs(position.y - anchor.groundY) > 4) continue;
        const prompt: InteriorPrompt =
          anchor.id === "santa-justa"
            ? { action: "ride-up", id: anchor.id, key: "F", text: `ride ${anchor.name}` }
            : { action: "enter", id: anchor.id, key: "F", text: `enter ${anchor.name}` };
        if (!best || distance < best.distance) best = { prompt, distance };
      }
      return best?.prompt;
    }
    if (!currentAnchor || !currentId) return undefined;
    if (state === "inside" && currentId !== "santa-justa") {
      const trigger = insideExitTrigger(currentAnchor);
      const pocket = interiorPocket(currentAnchor);
      if (
        Math.hypot(position.x - trigger.x, position.z - trigger.z) <=
          INTERIOR_LAYOUTS[currentId].exitRadius &&
        Math.abs(position.y - pocket.y) <= 2
      )
        return {
          action: "exit",
          id: currentId,
          key: "F",
          text: `leave ${currentAnchor.name}`,
        };
      return undefined;
    }
    if (state === "lift-top" && currentAnchor.lift) {
      const { lift } = currentAnchor;
      if (
        position.x >= lift.walkway.minX - 1 &&
        position.x <= lift.walkway.maxX + 1 &&
        position.z >= lift.walkway.minZ - 1 &&
        position.z <= lift.walkway.maxZ + 1 &&
        Math.abs(position.y - lift.topY) <= 2
      )
        return {
          action: "ride-down",
          id: "santa-justa",
          key: "F",
          text: "ride down · Elevador de Santa Justa",
        };
    }
    return undefined;
  }

  function interact(position: Vec3, heading: number): boolean {
    void heading;
    const prompt = nearby(position);
    if (!prompt) return false;
    const anchor = findAnchor(prompt.id);
    if (!anchor) return false;
    currentId = prompt.id;
    currentAnchor = anchor;
    fadeIn = 0;
    if (prompt.action === "enter") {
      state = "entering";
      timer = 0;
      pending = "enter";
      return true;
    }
    if (prompt.action === "exit") {
      state = "exiting";
      timer = 0;
      pending = "exit";
      return true;
    }
    if (prompt.action === "ride-up") {
      if (!anchor.lift) return false;
      state = "entering";
      timer = 0;
      pending = "ride-up";
      return true;
    }
    state = "lift-returning";
    liftT = 1;
    pending = "ride-down";
    return true;
  }

  function leave(): readonly InteriorEvent[] {
    if (state === "outside") return [];
    const events: InteriorEvent[] = [];
    const anchor = currentAnchor ?? (currentId ? findAnchor(currentId) : undefined);
    const id = currentId;
    if (anchor)
      events.push({ type: "teleport", position: anchor.exit, heading: anchor.exitHeading });
    if (id === "santa-justa") events.push({ type: "exit-lift", id });
    else if (id) events.push({ type: "exit", id });
    state = "outside";
    currentId = null;
    currentAnchor = undefined;
    pending = null;
    timer = 0;
    liftT = 0;
    fadeIn = 0;
    return events;
  }

  function update(dt: number, position: Vec3): readonly InteriorEvent[] {
    const events: InteriorEvent[] = [];
    const step = Math.max(0, Math.min(dt, 0.5));
    if (fadeIn > 0) fadeIn = Math.max(0, fadeIn - step);
    if (state === "entering") {
      timer += step;
      if (timer >= INTERIOR_FADE_SECONDS) {
        if (pending === "enter" && currentAnchor && currentId) {
          const spawn = insideSpawn(currentAnchor);
          events.push({ type: "enter", id: currentId });
          events.push({ type: "teleport", position: spawn.position, heading: spawn.heading });
          state = "inside";
          timer = 0;
          fadeIn = INTERIOR_FADE_SECONDS;
        } else if (pending === "ride-up" && currentAnchor?.lift) {
          const { lift } = currentAnchor;
          events.push({ type: "enter-lift", id: "santa-justa" });
          events.push({
            type: "place",
            position: liftCabinPosition(lift, 0),
            heading: lift.cabinHeading,
          });
          state = "lift-riding";
          liftT = 0;
          timer = 0;
          fadeIn = INTERIOR_FADE_SECONDS;
        } else if (pending === "ride-up") {
          state = "outside";
          currentId = null;
          currentAnchor = undefined;
          timer = 0;
        }
        pending = null;
      }
      return events;
    }
    if (state === "inside") {
      if (!currentAnchor || !currentId || !findAnchor(currentId)) return leave();
      const pocket = interiorPocket(currentAnchor);
      const bounds = insideBounds(currentAnchor);
      const out =
        position.y < pocket.y - 2 ||
        position.x < bounds.minX - 2 ||
        position.x > bounds.maxX + 2 ||
        position.z < bounds.minZ - 2 ||
        position.z > bounds.maxZ + 2;
      if (out) {
        const spawn = insideSpawn(currentAnchor);
        events.push({ type: "teleport", position: spawn.position, heading: spawn.heading });
      }
      return events;
    }
    if (state === "exiting") {
      timer += step;
      if (timer >= INTERIOR_FADE_SECONDS) {
        if (currentAnchor && currentId) {
          events.push({
            type: "teleport",
            position: currentAnchor.exit,
            heading: currentAnchor.exitHeading,
          });
          events.push({ type: "exit", id: currentId });
        }
        state = "outside";
        currentId = null;
        currentAnchor = undefined;
        pending = null;
        timer = 0;
        fadeIn = INTERIOR_FADE_SECONDS;
      }
      return events;
    }
    if (state === "lift-riding") {
      if (!currentAnchor?.lift) return leave();
      const { lift } = currentAnchor;
      liftT = Math.min(1, liftT + step / LIFT_UP_SECONDS);
      events.push({
        type: "place",
        position: liftCabinPosition(lift, liftT),
        heading: lift.cabinHeading,
      });
      if (liftT >= 1) {
        state = "lift-top";
        timer = 0;
        events.push({ type: "teleport", position: lift.topStand, heading: lift.topHeading });
        events.push({ type: "lift-top", id: "santa-justa" });
      }
      return events;
    }
    if (state === "lift-top") {
      if (!currentAnchor?.lift) return leave();
      const { lift } = currentAnchor;
      const out =
        position.y < lift.topY - 3 ||
        position.x < lift.walkway.minX - 2 ||
        position.x > lift.walkway.maxX + 2 ||
        position.z < lift.walkway.minZ - 2 ||
        position.z > lift.walkway.maxZ + 2;
      if (out) events.push({ type: "teleport", position: lift.topStand, heading: lift.topHeading });
      return events;
    }
    if (state === "lift-returning") {
      if (!currentAnchor?.lift) return leave();
      const { lift } = currentAnchor;
      liftT = Math.max(0, liftT - step / LIFT_DOWN_SECONDS);
      events.push({
        type: "place",
        position: liftCabinPosition(lift, liftT),
        heading: lift.cabinHeading,
      });
      if (liftT <= 0) {
        events.push({
          type: "teleport",
          position: currentAnchor.exit,
          heading: currentAnchor.exitHeading,
        });
        events.push({ type: "exit-lift", id: "santa-justa" });
        state = "outside";
        currentId = null;
        currentAnchor = undefined;
        pending = null;
        timer = 0;
        fadeIn = INTERIOR_FADE_SECONDS;
      }
      return events;
    }
    return events;
  }

  function groundHeight(x: number, z: number): number | undefined {
    if (!currentAnchor) return undefined;
    if (state === "inside" || state === "exiting") {
      if (currentId === "santa-justa") return undefined;
      const bounds = insideBounds(currentAnchor);
      if (x < bounds.minX - 2 || x > bounds.maxX + 2 || z < bounds.minZ - 2 || z > bounds.maxZ + 2)
        return undefined;
      return interiorPocket(currentAnchor).y;
    }
    if (state === "lift-riding" || state === "lift-returning") {
      const lift = currentAnchor.lift;
      if (!lift || Math.hypot(x - lift.x, z - lift.z) > 3) return undefined;
      return liftCabinPosition(lift, liftT).y;
    }
    if (state === "lift-top") {
      const lift = currentAnchor.lift;
      if (!lift) return undefined;
      if (
        x < lift.walkway.minX - 1 ||
        x > lift.walkway.maxX + 1 ||
        z < lift.walkway.minZ - 1 ||
        z > lift.walkway.maxZ + 1
      )
        return undefined;
      return lift.topY;
    }
    return undefined;
  }

  function enter(id: InteriorId): boolean {
    if (state !== "outside") return false;
    const anchor = findAnchor(id);
    if (!anchor) return false;
    if (id === "santa-justa" && !anchor.lift) return false;
    currentId = id;
    currentAnchor = anchor;
    state = "entering";
    timer = 0;
    fadeIn = 0;
    pending = id === "santa-justa" ? "ride-up" : "enter";
    return true;
  }

  function reset(): void {
    state = "outside";
    currentId = null;
    currentAnchor = undefined;
    pending = null;
    timer = 0;
    liftT = 0;
    fadeIn = 0;
  }

  return {
    get state() {
      return state;
    },
    get id() {
      return currentId;
    },
    get busy() {
      return isBusy();
    },
    get active() {
      return isActive();
    },
    get liftT() {
      return liftT;
    },
    get fade() {
      return fade();
    },
    get snapshot(): InteriorSnapshot {
      return {
        state,
        id: currentId,
        busy: isBusy(),
        active: isActive(),
        liftT,
        floorY: floorY(),
        fade: fade(),
      };
    },
    nearby,
    interact,
    update,
    groundHeight,
    leave,
    enter,
    reset,
  };
}
