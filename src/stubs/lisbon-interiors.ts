import { makeCanvasTexture } from "../rendering/texture-factory";
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  PlaneGeometry,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ChunkStreamer, TerrainSampler, Vec2 } from "../contracts";
import type { Garage } from "../gameplay/garages";
import { createFade, type InteriorPlace, nearestPlace } from "../gameplay/interiors";
import { near } from "../gameplay/mission-kit";
import { fitFacade } from "./lisbon-garages";
import { createInteriorSets, type InteriorSet } from "./lisbon-interior-sets";

/**
 * Enterable places in the streamed city (R7 C12): Inês's safe house in
 * Mouraria and a café on the Baixa's riverside arcade. Their doors are fitted
 * to the nearest façade as tiles stream in, like the repaint garages. Going
 * in fades to black, swaps the view onto a closed set far below the street
 * and fades back; the street keeps running around the door.
 */

export interface PlaceSite {
  readonly id: string;
  readonly kind: Exclude<InteriorPlace["kind"], "garage">;
  readonly name: string;
  readonly anchor: Vec2;
}

/** Invented places on real streets. */
export const PLACE_SITES: readonly PlaceSite[] = [
  { id: "candeia", kind: "tasca", name: "Tasca da Candeia", anchor: { x: 268, z: -262 } },
  { id: "linha", kind: "clothes", name: "Linha do Chiado", anchor: { x: -346, z: -328 } },
  { id: "pistao", kind: "mechanic", name: "Oficina Pistão", anchor: { x: -302, z: -148 } },
  { id: "folha", kind: "news", name: "Folha do Rossio", anchor: { x: -158, z: -455 } },
  {
    id: "casa-ines",
    kind: "safehouse",
    name: "Casa da Inês",
    anchor: near(38.7144, -9.1338),
  },
  {
    id: "cafe-ribeira-velha",
    kind: "cafe",
    name: "Café Ribeira Velha",
    anchor: near(38.70905, -9.1371),
  },
];

/** Streets a front door may open onto, footways and squares included. */
const DOOR_STREETS = new Set([
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "service",
  "pedestrian",
  "footway",
]);

/** Layer the interior view renders; lights and the shown actors join it. */
const INTERIOR_LAYER = 5;

function painted(geometry: BufferGeometry, colour: number, x: number, y: number, z: number) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.applyMatrix4(new Matrix4().setPosition(x, y, z));
  g.deleteAttribute("uv");
  const c = new Color(colour);
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new Float32BufferAttribute(colours, 3));
  return g;
}

/** The street door; local −Z faces the street, the wall is at +0.5. */
function doorGeometry(kind: PlaceSite["kind"]) {
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, colour: number, x: number, y: number, z: number) =>
    parts.push(painted(new BoxGeometry(w, h, d), colour, x, y, z));
  if (kind === "safehouse") {
    // Limestone surround, green panelled door, a step and a wall lamp.
    box(1.6, 2.75, 0.12, 0xe6dcc6, 0, 1.38, 0.42);
    box(1.1, 2.3, 0.08, 0x2f5f45, 0, 1.15, 0.34);
    for (const y of [0.6, 1.55]) {
      box(0.36, 0.6, 0.04, 0x285240, -0.24, y, 0.29);
      box(0.36, 0.6, 0.04, 0x285240, 0.24, y, 0.29);
    }
    box(0.05, 0.05, 0.08, 0xc9a24a, 0.38, 1.1, 0.27);
    box(1.6, 0.14, 0.5, 0xd8cdb5, 0, 0.07, 0.2);
    box(0.12, 0.3, 0.12, 0x1f2224, 1.0, 2.35, 0.36);
    box(0.08, 0.14, 0.08, 0xffd99a, 1.0, 2.28, 0.31);
  } else {
    // Glazed door and shop window under a striped awning.
    box(3.6, 2.9, 0.1, 0x5e3b23, 0, 1.45, 0.44);
    box(1.0, 2.3, 0.06, 0x3a2414, -1.05, 1.15, 0.38);
    box(0.84, 1.8, 0.03, 0xbfd8dc, -1.05, 1.25, 0.35);
    box(1.9, 1.6, 0.03, 0xf1d9a8, 0.6, 1.55, 0.37);
    box(1.9, 0.08, 0.1, 0x3a2414, 0.6, 0.72, 0.34);
    for (let i = 0; i < 6; i++)
      box(0.6, 0.06, 1.1, i % 2 ? 0xf3eee4 : 0x9e2b25, -1.5 + i * 0.6, 3.05, -0.1);
    box(3.6, 0.22, 0.06, 0x9e2b25, 0, 2.93, -0.64);
  }
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function signTexture(text: string, small: string, background: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = background;
    context.fillRect(0, 0, 512, 112);
    context.strokeStyle = "#f1e7cf";
    context.lineWidth = 5;
    context.strokeRect(8, 8, 496, 96);
    context.fillStyle = "#f6edd8";
    context.textAlign = "center";
    context.textBaseline = "middle";
    let size = 50;
    context.font = `600 ${size}px Georgia, serif`;
    while (size > 20 && context.measureText(text).width > 470) {
      size -= 2;
      context.font = `600 ${size}px Georgia, serif`;
    }
    context.fillText(text, 256, small ? 48 : 58);
    if (small) {
      context.font = "500 20px Georgia, serif";
      context.fillText(small, 256, 88);
    }
  }
  const texture = makeCanvasTexture({ name: `door-${text}`, role: "color" }, canvas);
  return texture;
}

export interface InteriorsOptions {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly streamer: ChunkStreamer;
  readonly terrain: TerrainSampler;
  /** Element the fade overlay covers. */
  readonly overlay: HTMLElement;
  /** Repaint garages fitted so far; the car is driven into these. */
  readonly garages: () => readonly Garage[];
  readonly sites?: readonly PlaceSite[];
}

export interface Inside {
  readonly place: InteriorPlace;
  readonly set: InteriorSet;
}

export function createInteriors({
  scene,
  camera,
  streamer,
  terrain,
  overlay,
  garages,
  sites = PLACE_SITES,
}: InteriorsOptions) {
  const root = new Group();
  root.name = "lisbon:places";
  scene.add(root);
  const sets = createInteriorSets(scene);
  const material = new MeshLambertMaterial({ vertexColors: true });
  const fronts = new Map<PlaceSite["kind"], BufferGeometry>();
  const fitted = new Map<string, { place: InteriorPlace; sign: Mesh; dispose(): void }>();

  function fit() {
    for (const site of sites) {
      if (fitted.has(site.id)) continue;
      const { x, z } = site.anchor;
      const loaded = [...streamer.loaded.values()];
      if (!loaded.some(({ bounds: b }) => x >= b.minX && x < b.maxX && z >= b.minZ && z < b.maxZ))
        continue;
      const near = loaded.filter(
        ({ bounds: b }) =>
          x > b.minX - 100 && x < b.maxX + 100 && z > b.minZ - 100 && z < b.maxZ + 100,
      );
      const facade = fitFacade(site.anchor, near, {
        classes: DOOR_STREETS,
        minWall: site.kind !== "safehouse" ? 5 : 2.4,
        radius: 70,
      });
      if (!facade) continue;
      const y = terrain.getHeightAt(facade.door.x, facade.door.z);
      if (y === undefined) continue;
      let front = fronts.get(site.kind);
      if (!front) fronts.set(site.kind, (front = doorGeometry(site.kind)));
      const group = new Group();
      group.name = site.id;
      group.position.set(facade.door.x, y, facade.door.z);
      group.rotation.y = facade.heading;
      group.add(new Mesh(front, material));
      const shop = site.kind !== "safehouse";
      const texture =
        site.kind === "safehouse"
          ? signTexture("17", "", "#2a5c95")
          : signTexture(
              site.name.toUpperCase(),
              {
                cafe: "CAFÉ · PASTELARIA",
                tasca: "PETISCOS",
                news: "JORNAIS · REVISTAS",
                mechanic: "AUTOMÓVEIS",
                clothes: "VESTUÁRIO",
              }[site.kind],
              "#5e3b23",
            );
      const sign = new Mesh(
        shop ? new PlaneGeometry(3.4, 0.74) : new PlaneGeometry(0.34, 0.2),
        new MeshBasicMaterial({ map: texture, toneMapped: false }),
      );
      if (shop) sign.position.set(0, 3.55, 0.36);
      else sign.position.set(-0.62, 2.0, 0.33);
      sign.rotation.y = Math.PI;
      group.add(sign);
      root.add(group);
      const place: InteriorPlace = {
        id: site.id,
        kind: site.kind,
        name: site.name,
        // The doorway, a step out onto the pavement.
        door: {
          x: facade.door.x - Math.sin(facade.heading) * 0.5,
          z: facade.door.z - Math.cos(facade.heading) * 0.5,
        },
        heading: facade.heading,
      };
      fitted.set(site.id, {
        sign,
        place,
        dispose() {
          root.remove(group);
          texture.dispose();
          sign.geometry.dispose();
          (sign.material as MeshBasicMaterial).dispose();
        },
      });
    }
  }
  fit();
  const offLoad = streamer.onLoad(() => fit());

  // Fade overlay.
  const curtain = document.createElement("div");
  curtain.className = "interior-fade";
  curtain.setAttribute("aria-hidden", "true");
  Object.assign(curtain.style, {
    position: "fixed",
    inset: "0",
    background: "#050506",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "1",
    display: "none",
  });
  overlay.append(curtain);
  const fade = createFade();
  let inside: Inside | undefined;
  let shown: Object3D[] = [];
  let streetLayers = camera.layers.mask;

  function setLayer(objects: readonly Object3D[], on: boolean) {
    for (const object of objects)
      object.traverse((child) => {
        if (on) child.layers.enable(INTERIOR_LAYER);
        else child.layers.disable(INTERIOR_LAYER);
      });
  }
  function lights() {
    const found: Object3D[] = [];
    scene.traverse((object) => {
      if ((object as { isLight?: boolean }).isLight) found.push(object);
    });
    return found;
  }

  function places(): InteriorPlace[] {
    return [
      ...[...fitted.values()].map(({ place }) => place),
      ...garages().map((garage): InteriorPlace => ({
        id: garage.id,
        kind: "garage",
        name: garage.name,
        door: garage.door,
        heading: garage.heading,
      })),
    ];
  }

  return {
    visitSigns(visit: (object: Mesh) => void) {
      for (const { sign } of fitted.values()) visit(sign);
    },
    /** Places fitted so far, garages included. */
    get places() {
      return places();
    },
    /** The door within reach on foot. */
    nearby(point: Vec2) {
      return nearestPlace(places(), point);
    },
    get inside() {
      return inside;
    },
    /** True while a fade runs; input waits for it. */
    get busy() {
      return fade.busy;
    },
    /**
     * Fades out, shows `place`'s set with the given actors (the player's
     * figure or car) and fades in. `onBlack` runs at the black frame.
     */
    enter(place: InteriorPlace, actors: readonly Object3D[], onBlack?: () => void) {
      if (inside) return false;
      return fade.start(() => {
        const set = sets.get(place.kind);
        set.group.visible = true;
        // Render only the set, its actors and the lights, so the city above
        // costs nothing and no shader is recompiled for a new light count.
        shown = [set.group, ...actors, ...lights()];
        setLayer(shown, true);
        streetLayers = camera.layers.mask;
        camera.layers.set(INTERIOR_LAYER);
        inside = { place, set };
        onBlack?.();
      });
    },
    /** Fades out, back to the street, then `onBlack` places the player. */
    leave(onBlack?: () => void) {
      if (!inside) return false;
      return fade.start(() => {
        if (inside) inside.set.group.visible = false;
        setLayer(shown, false);
        shown = [];
        camera.layers.mask = streetLayers;
        inside = undefined;
        onBlack?.();
      });
    },
    /** A fade to black and back while staying inside, such as sleeping. */
    blink(onBlack: () => void) {
      return fade.start(onBlack);
    },
    step(deltaSeconds: number, daylight: number, visitFade = 0) {
      fade.step(deltaSeconds);
      const opacity = Math.max(fade.opacity, visitFade);
      curtain.style.display = opacity > 0 ? "block" : "none";
      curtain.style.opacity = opacity.toFixed(3);
      inside?.set.setDaylight(daylight);
    },
    dispose() {
      offLoad();
      if (inside) {
        setLayer(shown, false);
        camera.layers.mask = streetLayers;
      }
      for (const entry of fitted.values()) entry.dispose();
      fitted.clear();
      for (const geometry of fronts.values()) geometry.dispose();
      material.dispose();
      sets.dispose();
      curtain.remove();
      scene.remove(root);
    },
  };
}

export type Interiors = ReturnType<typeof createInteriors>;
