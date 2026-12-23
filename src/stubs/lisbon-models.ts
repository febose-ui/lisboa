import type { Object3D } from "three";
import { readArcadeModel, type ArcadeModel } from "./lisbon-arcade";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readFigureModels, type FigureModels } from "../ai/peds";
import { registerPlayerModel } from "../player";
import { registerVehicleModel } from "../vehicles";
import { registerStreetModels, registerTreeModels } from "../world/props";
import arcadeUrl from "../assets/models/arcade.glb?url";
import archUrl from "../assets/models/arch.glb?url";
import belemUrl from "../assets/models/belem.glb?url";
import bicaUrl from "../assets/models/bica.glb?url";
import busUrl from "../assets/models/bus.glb?url";
import columnsUrl from "../assets/models/columns.glb?url";
import crowdUrl from "../assets/models/crowd.glb?url";
import gloriaUrl from "../assets/models/gloria.glb?url";
import hatchbackUrl from "../assets/models/hatchback.glb?url";
import motorbikeUrl from "../assets/models/motorbike.glb?url";
import playerUrl from "../assets/models/player.glb?url";
import policeUrl from "../assets/models/police.glb?url";
import statueUrl from "../assets/models/statue.glb?url";
import streetUrl from "../assets/models/street.glb?url";
import ferryUrl from "../assets/models/ferry.glb?url";
import tramUrl from "../assets/models/tram.glb?url";
import bridgeUrl from "../assets/models/bridge.glb?url";
import castleUrl from "../assets/models/castle.glb?url";
import harbourUrl from "../assets/models/harbour.glb?url";
import cristoReiUrl from "../assets/models/cristo-rei.glb?url";
import jeronimosUrl from "../assets/models/jeronimos.glb?url";
import padraoUrl from "../assets/models/padrao.glb?url";
import santaJustaUrl from "../assets/models/santa-justa.glb?url";
import taxiUrl from "../assets/models/taxi.glb?url";
import treesUrl from "../assets/models/trees.glb?url";
import vanUrl from "../assets/models/van.glb?url";

/** Models that a scene builder picks up by itself; absent until loaded. */
export const cityModels: {
  arcade?: ArcadeModel;
  arch?: Object3D;
  belem?: Object3D;
  bica?: Object3D;
  gloria?: Object3D;
  columns?: Object3D;
  crowd?: FigureModels;
  statue?: Object3D;
  tram?: Object3D;
  ferry?: Object3D;
  /** Skyline monuments by part name. */
  readonly landmarks: Partial<Record<string, Object3D>>;
} = { landmarks: {} };

function installLandmarks(root: Object3D) {
  for (const part of root.children) cityModels.landmarks[part.name] = part;
}

/**
 * Loads the original Blender art (tools/blender) before the scene is built.
 * Every consumer has a procedural fallback, so a model that fails to load is
 * reported and skipped rather than stopping the game.
 */
export async function loadCityModels(): Promise<number> {
  const loader = new GLTFLoader();
  const jobs: readonly (readonly [string, (root: Object3D) => void])[] = [
    [hatchbackUrl, (root) => registerVehicleModel("hatchback", root)],
    [taxiUrl, (root) => registerVehicleModel("taxi", root)],
    [policeUrl, (root) => registerVehicleModel("police", root)],
    [vanUrl, (root) => registerVehicleModel("van", root)],
    [busUrl, (root) => registerVehicleModel("bus", root)],
    [motorbikeUrl, (root) => registerVehicleModel("motorbike", root)],
    [playerUrl, registerPlayerModel],
    [crowdUrl, (root) => (cityModels.crowd = readFigureModels(root))],
    [treesUrl, registerTreeModels],
    [statueUrl, (root) => (cityModels.statue = root)],
    [arcadeUrl, (root) => (cityModels.arcade = readArcadeModel(root))],
    [archUrl, (root) => (cityModels.arch = root)],
    [belemUrl, (root) => (cityModels.belem = root)],
    [streetUrl, registerStreetModels],
    [columnsUrl, (root) => (cityModels.columns = root)],
    [tramUrl, (root) => (cityModels.tram = root)],
    [ferryUrl, (root) => (cityModels.ferry = root)],
    ...[bridgeUrl, castleUrl, harbourUrl, cristoReiUrl, jeronimosUrl, padraoUrl, santaJustaUrl].map(
      (url) => [url, installLandmarks] as const,
    ),
    [gloriaUrl, (root) => (cityModels.gloria = root)],
    [bicaUrl, (root) => (cityModels.bica = root)],
  ];
  const loaded = await Promise.all(
    jobs.map(async ([url, install]) => {
      try {
        const { scene } = await loader.loadAsync(url);
        install(scene);
        return 1;
      } catch (error) {
        console.warn(`Model ${url} was skipped`, error);
        return 0;
      }
    }),
  );
  return loaded.reduce<number>((total, count) => total + count, 0);
}
