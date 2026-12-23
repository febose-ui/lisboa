import type * as THREE from "three";
import type { TerrainSampler, Vec3 } from "../contracts";
import {
  createInteriorState,
  type InteriorAnchor,
  type InteriorEvent,
  type InteriorId,
  type InteriorPrompt,
  type InteriorSnapshot,
} from "../world/landmarks/lisbon/interiors";
import {
  buildCastleInterior,
  buildJeronimosInterior,
  buildLiftCabin,
  buildLiftWalkway,
  type BuiltInterior,
} from "../world/landmarks/lisbon/interior-scenes";

export interface StaticColliderPart {
  readonly geometry: THREE.BufferGeometry;
  readonly kind: "wall" | "deck" | "ground";
}

export interface StaticColliderHost {
  addStatic(key: string, parts: readonly StaticColliderPart[]): void;
  removeStatic(key: string): void;
}

export interface LisbonInteriorsOptions {
  readonly scene: THREE.Scene;
  readonly terrain: TerrainSampler;
  readonly physics?: StaticColliderHost;
  readonly anchors: () => readonly InteriorAnchor[];
  readonly place: (position: Vec3, heading: number) => void;
  readonly teleport: (position: Vec3, heading: number) => void;
  readonly flash: (text: string) => void;
  readonly onLiftRide?: (active: boolean) => void;
}

export interface LisbonInteriors {
  update(seconds: number, player: { readonly position: Vec3; readonly heading: number }): void;
  prompt(position: Vec3): InteriorPrompt | undefined;
  interact(position: Vec3, heading: number): boolean;
  leave(): void;
  enter(id: InteriorId): boolean;
  groundHeight(x: number, z: number): number | undefined;
  anchor(id: InteriorId): InteriorAnchor | undefined;
  anchors(): readonly InteriorAnchor[];
  readonly snapshot: InteriorSnapshot;
  readonly active: boolean;
  readonly busy: boolean;
  dispose(): void;
}

const SCENE_KEYS: Readonly<Record<InteriorId, string>> = {
  jeronimos: "interior:jeronimos",
  castelo: "interior:castelo",
  "santa-justa": "interior:santa-justa-walkway",
};

export function createLisbonInteriors(options: LisbonInteriorsOptions): LisbonInteriors {
  const state = createInteriorState(options.anchors);
  let scene: { id: InteriorId; built: BuiltInterior } | undefined;
  let liftCabin: { group: THREE.Group; dispose(): void } | undefined;
  let liftWalkway: ReturnType<typeof buildLiftWalkway> | undefined;
  let liftActive = false;
  let fade: HTMLElement | undefined;
  if (typeof document !== "undefined") {
    fade = document.createElement("div");
    fade.className = "interior-fade";
    fade.setAttribute("aria-hidden", "true");
    fade.style.cssText =
      "position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:60;";
    document.body.append(fade);
  }

  function enterScene(id: InteriorId) {
    if (scene) exitScene(scene.id);
    const anchor = options.anchors().find((item) => item.id === id);
    if (!anchor || id === "santa-justa") return;
    const built = id === "jeronimos" ? buildJeronimosInterior(anchor) : buildCastleInterior(anchor);
    options.scene.add(built.group);
    options.physics?.addStatic(SCENE_KEYS[id], [
      { geometry: built.walls, kind: "wall" },
      { geometry: built.deck, kind: "deck" },
    ]);
    scene = { id, built };
  }

  function exitScene(id: InteriorId) {
    if (!scene || scene.id !== id) return;
    options.physics?.removeStatic(SCENE_KEYS[id]);
    options.scene.remove(scene.built.group);
    scene.built.dispose();
    scene = undefined;
  }

  function startLift() {
    const anchor = options.anchors().find((item) => item.id === "santa-justa");
    if (!anchor?.lift) return;
    if (!liftWalkway) {
      const built = buildLiftWalkway(anchor.lift);
      options.physics?.addStatic(SCENE_KEYS["santa-justa"], [
        { geometry: built.walls, kind: "wall" },
        { geometry: built.deck, kind: "deck" },
      ]);
      liftWalkway = built;
    }
    if (!liftCabin) {
      liftCabin = buildLiftCabin();
      options.scene.add(liftCabin.group);
    }
    liftCabin.group.position.set(anchor.lift.x, anchor.lift.baseY, anchor.lift.z);
    if (!liftActive) {
      liftActive = true;
      options.onLiftRide?.(true);
    }
  }

  function endLift() {
    if (liftWalkway) {
      options.physics?.removeStatic(SCENE_KEYS["santa-justa"]);
      liftWalkway.dispose();
      liftWalkway = undefined;
    }
    if (liftCabin) {
      options.scene.remove(liftCabin.group);
      liftCabin.dispose();
      liftCabin = undefined;
    }
    if (liftActive) {
      liftActive = false;
      options.onLiftRide?.(false);
    }
  }

  function apply(events: readonly InteriorEvent[]) {
    for (const event of events) {
      if (event.type === "enter" && event.id) enterScene(event.id);
      else if (event.type === "exit" && event.id) exitScene(event.id);
      else if (event.type === "enter-lift") startLift();
      else if (event.type === "exit-lift") endLift();
      else if (event.type === "teleport" && event.position) {
        options.teleport(event.position, event.heading ?? 0);
      } else if (event.type === "place" && event.position) {
        options.place(event.position, event.heading ?? 0);
        if (liftCabin)
          liftCabin.group.position.set(event.position.x, event.position.y, event.position.z);
      }
    }
  }

  return {
    update(seconds, player) {
      apply(state.update(seconds, player.position));
      if (fade) fade.style.opacity = String(state.fade);
    },
    prompt: (position) => state.nearby(position),
    interact(position, heading) {
      const handled = state.interact(position, heading);
      if (handled) apply(state.update(0, position));
      return handled;
    },
    leave() {
      apply(state.leave());
      if (fade) fade.style.opacity = "0";
    },
    enter: (id) => state.enter(id),
    groundHeight: (x, z) => state.groundHeight(x, z),
    anchor: (id) => options.anchors().find((item) => item.id === id),
    anchors: () => options.anchors(),
    get snapshot() {
      return state.snapshot;
    },
    get active() {
      return state.active;
    },
    get busy() {
      return state.busy;
    },
    dispose() {
      apply(state.leave());
      endLift();
      if (scene) exitScene(scene.id);
      fade?.remove();
      fade = undefined;
    },
  };
}
