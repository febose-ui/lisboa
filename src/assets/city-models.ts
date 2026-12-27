import type { Object3D } from "three";
import archUrl from "./models/arch.glb?url";
import archNearUrl from "./models/arch-near.glb?url";
import bicaUrl from "./models/bica.glb?url";
import bolaUrl from "./models/bola.glb?url";
import bridgeUrl from "./models/bridge.glb?url";
import castleUrl from "./models/castle.glb?url";
import columnsUrl from "./models/columns.glb?url";
import cristoReiUrl from "./models/cristo-rei.glb?url";
import ferryUrl from "./models/ferry.glb?url";
import fittingsUrl from "./models/fittings.glb?url";
import gloriaUrl from "./models/gloria.glb?url";
import harbourUrl from "./models/harbour.glb?url";
import jeronimosUrl from "./models/jeronimos.glb?url";
import lavraUrl from "./models/lavra.glb?url";
import padraoUrl from "./models/padrao.glb?url";
import santaJustaUrl from "./models/santa-justa.glb?url";
import streetUrl from "./models/street.glb?url";
import tramUrl from "./models/tram.glb?url";

const URLS = {
  arch: archUrl,
  "arch-near": archNearUrl,
  bica: bicaUrl,
  bola: bolaUrl,
  bridge: bridgeUrl,
  castle: castleUrl,
  columns: columnsUrl,
  "cristo-rei": cristoReiUrl,
  ferry: ferryUrl,
  fittings: fittingsUrl,
  gloria: gloriaUrl,
  harbour: harbourUrl,
  jeronimos: jeronimosUrl,
  lavra: lavraUrl,
  padrao: padraoUrl,
  "santa-justa": santaJustaUrl,
  street: streetUrl,
  tram: tramUrl,
} as const;
export type CityModel = keyof typeof URLS;

const pending = new Map<CityModel, Promise<Object3D | undefined>>();
const ready = new Map<CityModel, Object3D>();

/** A model that has already arrived, for builders that cannot wait. */
export const cityModel = (name: CityModel): Object3D | undefined => ready.get(name);

/**
 * Fetch an original Blender model (tools/blender/glb) once, on first use. The
 * files are streamed separately, so ask for one only when its site is near. Every
 * caller keeps a procedural fallback: a failed load resolves to undefined and
 * the next request tries again.
 */
export function loadCityModel(name: CityModel): Promise<Object3D | undefined> {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("models") === "0")
    return Promise.resolve(undefined);
  const known = pending.get(name);
  if (known) return known;
  const loading = import("three/examples/jsm/loaders/GLTFLoader.js")
    .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(URLS[name]))
    .then(({ scene }) => {
      ready.set(name, scene);
      return scene as Object3D;
    })
    .catch((error: unknown) => {
      pending.delete(name);
      console.warn(`Model ${name} was skipped`, error);
      return undefined;
    });
  pending.set(name, loading);
  return loading;
}
