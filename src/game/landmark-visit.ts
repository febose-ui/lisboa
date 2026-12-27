import type { Scene } from "three";
import type { Vec3 } from "../contracts";
import type { LisbonLandmarkSet, StaticColliderHost } from "../world/landmarks/lisbon/registry";
import { createInteriorState, type InteriorEvent } from "../world/landmarks/lisbon/interiors";
import {
  buildCastleInterior,
  buildJeronimosInterior,
  buildLiftCabin,
  type BuiltInterior,
} from "../world/landmarks/lisbon/interior-scenes";
import { loadSculpts, readySculpts } from "../world/landmarks/lisbon/sculpts";

export function createLandmarkVisit(
  scene: Scene,
  landmarks: Pick<LisbonLandmarkSet, "interiorAnchors" | "setLiftRide">,
  contacts: StaticColliderHost | undefined,
  teleport: (position: Vec3, heading: number, snap: boolean) => void,
) {
  const visit = createInteriorState(landmarks.interiorAnchors);
  let room: BuiltInterior | undefined;
  let cabin: ReturnType<typeof buildLiftCabin> | undefined;
  let nextLoad = 0;
  const roomKey = "landmark:room";

  function apply(events: readonly InteriorEvent[]) {
    for (const event of events) {
      if (event.type === "enter") {
        const anchor = landmarks.interiorAnchors().find((a) => a.id === event.id);
        if (!anchor) continue;
        const build = event.id === "jeronimos" ? buildJeronimosInterior : buildCastleInterior;
        room = build(anchor, readySculpts("fittings"));
        scene.add(room.group);
        contacts?.addStatic(roomKey, [
          { geometry: room.walls, kind: "wall" },
          { geometry: room.deck, kind: "deck" },
        ]);
      } else if (event.type === "exit" && room) {
        contacts?.removeStatic(roomKey);
        scene.remove(room.group);
        room.dispose();
        room = undefined;
      } else if (event.type === "enter-lift") {
        cabin = buildLiftCabin(readySculpts("santa-justa"));
        scene.add(cabin.group);
      } else if (event.type === "exit-lift") {
        landmarks.setLiftRide(false);
        if (cabin) {
          scene.remove(cabin.group);
          cabin.dispose();
          cabin = undefined;
        }
      } else if (event.position && (event.type === "teleport" || event.type === "place")) {
        const { x, y, z } = event.position;
        if (event.type === "place") cabin?.group.position.set(x, y, z);
        teleport(event.position, event.heading ?? 0, event.type === "teleport");
      }
    }
  }

  return {
    state: visit,
    interact(position: Vec3, heading: number) {
      if (!visit.interact(position, heading)) return false;
      if (visit.id === "santa-justa") landmarks.setLiftRide(true);
      return true;
    },
    get moving() {
      return visit.state === "lift-riding" || visit.state === "lift-returning";
    },
    get exit() {
      return visit.active
        ? landmarks.interiorAnchors().find((a) => a.id === visit.id)?.exit
        : undefined;
    },
    leave() {
      apply(visit.leave());
    },
    update(dt: number, position: Vec3) {
      if (visit.active) apply(visit.update(dt, position));
      else if (visit.fade > 0) visit.update(dt, position);
      else if (!readySculpts("fittings") && performance.now() >= nextLoad) {
        nextLoad = performance.now() + 1000;
        if (
          landmarks
            .interiorAnchors()
            .some(
              (a) =>
                a.id !== "santa-justa" &&
                Math.hypot(a.entrance.x - position.x, a.entrance.z - position.z) < 100,
            )
        ) {
          void loadSculpts("fittings");
          nextLoad += 30000;
        }
      }
    },
  };
}
