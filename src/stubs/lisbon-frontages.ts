import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Sphere,
  Vector3,
  type Mesh,
  type Object3D,
  type Scene,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import facadesUrl from "../assets/models/facades.glb?url";
import towerUrl from "../assets/models/torreao.glb?url";
import type { Vec2 } from "../contracts";
import {
  cellAt,
  JOINERY,
  joineryOf,
  layoutWall,
  streetStorey,
  type BuildingDressing,
  type FacadeFront,
  type NameBoard,
  type RoofItem,
} from "../world/buildings";
import { SHOP_COUNT, SHOP_ROWS, shopAtlas, shopPaint, SIGN_SHARE } from "./lisbon-shops";
import { createSignBoards } from "./lisbon-signs";

export type Front = FacadeFront;

/** Takes the walls and roof furniture of one styled tile off its geometry. */
export function fronts(geometry: BufferGeometry): Front[] {
  const dressing = geometry.userData.dressing as BuildingDressing | undefined;
  delete geometry.userData.dressing;
  return [...(dressing?.fronts ?? [])];
}

/** Takes the walls and roof furniture separately so both survive worker transfer. */
export function takeDressing(geometry: BufferGeometry): {
  fronts: Front[];
  items: RoofItem[];
  boards: NameBoard[];
} {
  const dressing = geometry.userData.dressing as BuildingDressing | undefined;
  delete geometry.userData.dressing;
  return {
    fronts: [...(dressing?.fronts ?? [])],
    items: [...(dressing?.items ?? [])],
    boards: [...(dressing?.boards ?? [])],
  };
}

/** What a vertex of a part is painted with, from its Blender material. */
const FIXED = 0;
const JOINER = 1;
const PLASTER = 2;
const TILE = 3;

const linear = (hex: number) => {
  const { r, g, b } = new Color(hex);
  return [r, g, b] as const;
};
const woods = JOINERY.map(linear);
const paints = shopPaint.map(linear);
const WHITE = [1, 1, 1] as const;
type Tint = readonly [number, number, number];

/** One model as a single geometry: material colours and occlusion in the vertices. */
function bakePart(root: Object3D): BufferGeometry {
  const parts: BufferGeometry[] = [];
  root.updateWorldMatrix(true, true);
  const origin = root.matrixWorld.clone().invert();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as MeshStandardMaterial;
    const source = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(origin);
    const shade = source.getAttribute("color");
    const { count } = source.getAttribute("position");
    const colors = new Float32Array(count * 3);
    const name = material.name;
    const tile = name.startsWith("clay") && root.name !== "chimney";
    const slot =
      name === "wood"
        ? root.name === "dormer"
          ? FIXED
          : JOINER
        : name === "wall"
          ? PLASTER
          : tile
            ? TILE
            : FIXED;
    const { r, g, b } = tile ? { r: 1, g: 1, b: 1 } : material.color;
    for (let index = 0; index < count; index++) {
      colors[index * 3] = r * (shade?.getX(index) ?? 1);
      colors[index * 3 + 1] = g * (shade?.getY(index) ?? 1);
      colors[index * 3 + 2] = b * (shade?.getZ(index) ?? 1);
    }
    const part = new BufferGeometry();
    part.setAttribute("position", source.getAttribute("position"));
    part.setAttribute("normal", source.getAttribute("normal"));
    part.setAttribute("color", new Float32BufferAttribute(colors, 3));
    part.setAttribute("slot", new Float32BufferAttribute(new Float32Array(count).fill(slot), 1));
    const glazed = name === "pane" ? 1 : 0;
    part.setAttribute(
      "glazed",
      new Float32BufferAttribute(new Float32Array(count).fill(glazed), 1),
    );
    part.setIndex(source.getIndex());
    parts.push(part);
  });
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error(`Part "${root.name}" could not be merged`);
  return merged;
}

function partMaterial(night: { value: number }) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  material.name = "lisbon:facade-parts";
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.windowGlow = night;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float slot;
        attribute float glazed;
        attribute vec3 joinerTint;
        attribute vec3 plasterTint;
        varying vec2 vGlazed;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        // Joinery and roof tiles share a slot: no part has both.
        vColor.rgb *= slot < .5 ? vec3(1.) : abs(slot - ${PLASTER}.) < .5 ? plasterTint : joinerTint;
        // One light per storey of each window.
        vGlazed = vec2(glazed, fract(sin(dot(floor(instanceMatrix[3].xz * 3.) + (step(7.1, position.y) + step(13., position.y) + step(17.5, position.y)) * 3. + floor(position.x / 4.1 + .5) * 7., vec2(12.99, 78.23))) * 43758.55));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vGlazed;
        uniform float windowGlow;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .14, vGlazed.x);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vGlazed.x * step(.52, vGlazed.y) * windowGlow * vec3(.86, .47, .19) * .8;`,
      );
  };
  return material;
}

/** Instances of one part, refilled whenever the player has moved on. */
class PartBatch {
  readonly mesh: InstancedMesh;
  private matrices: Float32Array;
  private joiner: InstancedBufferAttribute;
  private plaster: InstancedBufferAttribute;
  private readonly bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  private readonly reach: number;
  count = 0;

  constructor(
    name: string,
    geometry: BufferGeometry,
    material: MeshStandardMaterial,
    shadow: boolean,
  ) {
    this.mesh = new InstancedMesh(geometry, material, 64);
    this.mesh.name = `facade:${name}`;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.boundingSphere = new Sphere(new Vector3(), 0);
    geometry.computeBoundingSphere();
    this.reach = geometry.boundingSphere!.radius + geometry.boundingSphere!.center.length();
    this.matrices = this.mesh.instanceMatrix.array as Float32Array;
    this.joiner = this.tint("joinerTint", 64);
    this.plaster = this.tint("plasterTint", 64);
  }

  private tint(name: string, size: number, from?: InstancedBufferAttribute) {
    const attribute = new InstancedBufferAttribute(new Float32Array(size * 3), 3);
    if (from) (attribute.array as Float32Array).set(from.array);
    attribute.setUsage(DynamicDrawUsage);
    this.mesh.geometry.setAttribute(name, attribute);
    return attribute;
  }

  private grow() {
    const size = this.matrices.length / 8;
    const next = new Float32Array(size * 16);
    next.set(this.matrices);
    // Frees the old buffers; attributes cannot change size once uploaded.
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.instanceMatrix = new InstancedBufferAttribute(next, 16);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.matrices = next;
    this.joiner = this.tint("joinerTint", size, this.joiner);
    this.plaster = this.tint("plasterTint", size, this.plaster);
  }

  begin() {
    this.count = 0;
    Object.assign(this.bounds, { minX: Infinity, minY: Infinity, minZ: Infinity });
    Object.assign(this.bounds, { maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity });
  }

  /** The part's X runs to the right of someone looking at its front; its Z faces them. */
  add(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    sx: number,
    sy: number,
    sz: number,
    joiner: Tint,
    plaster: Tint,
  ) {
    if ((this.count + 1) * 16 > this.matrices.length) this.grow();
    const at = this.count++;
    const m = this.matrices;
    const o = at * 16;
    m[o] = nz * sx;
    m[o + 1] = 0;
    m[o + 2] = -nx * sx;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = nx * sz;
    m[o + 9] = 0;
    m[o + 10] = nz * sz;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.joiner.setXYZ(at, joiner[0], joiner[1], joiner[2]);
    this.plaster.setXYZ(at, plaster[0], plaster[1], plaster[2]);
    const b = this.bounds;
    const reach = this.reach * Math.max(sx, sy, sz);
    b.minX = Math.min(b.minX, x - reach);
    b.maxX = Math.max(b.maxX, x + reach);
    b.minY = Math.min(b.minY, y - reach);
    b.maxY = Math.max(b.maxY, y + reach);
    b.minZ = Math.min(b.minZ, z - reach);
    b.maxZ = Math.max(b.maxZ, z + reach);
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    const { minX, maxX, minY, maxY, minZ, maxZ } = this.bounds;
    const sphere = this.mesh.boundingSphere!;
    sphere.center.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    sphere.radius = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2;
    for (const attribute of [this.mesh.instanceMatrix, this.joiner, this.plaster]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

/** Sign and window rectangles of the shopfront parts, in cell metres. */
const SHOPFRONTS = {
  pom_shop: {
    sign: [2.24, 2.88, 3.31, 0.108],
    view: [2.34, 0.45, 2.8, 0.014],
    awning: [2.6, 2.86],
  },
  old_shop: {
    sign: [2.0, 2.575, 2.845, 0.068],
    view: [1.84, 0.5, 2.35, 0.014],
    awning: [2.1, 2.54],
  },
  modern_shop: {
    sign: [3.1, 2.68, 3.06, 0.148],
    view: [3.2, 0.2, 2.62, 0.014],
    awning: [3.3, 2.68],
  },
} as const;

/** Parts deep enough for their shadow to show. */
const CASTS =
  /balcony|modern_door|cornice|eave|awning|sign|dormer|chimney|vent|plant|stairhead|solar|post|torreao|monument_door/;
const NEAR = 48;
const MIDDLE = 85;
const STRIPS = 115;

function shopPanels(night: { value: number }) {
  const panels = new InstancedMesh(
    new PlaneGeometry(),
    new MeshLambertMaterial({ map: shopAtlas() }),
    900,
  );
  const rects = new InstancedBufferAttribute(new Float32Array(900 * 4), 4);
  panels.geometry.setAttribute("shopRect", rects);
  panels.material.onBeforeCompile = (shader) => {
    shader.uniforms.streetNight = night;
    shader.vertexShader =
      "attribute vec4 shopRect; varying vec3 shopPoint; varying float shopView;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        shopPoint = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
        shopView = step(.1, shopRect.w);
        vMapUv = shopRect.xy + shopRect.zw * mix(vec2(.012), vec2(.988), uv);`,
      );
    shader.fragmentShader =
      "varying vec3 shopPoint; varying float shopView; uniform float streetNight;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 toEye = normalize(cameraPosition - shopPoint);
        float glancing = 1. - abs(dot(normal, normalize(vViewPosition)));
        vec2 reflected = vec2(atan(toEye.z, toEye.x) * 5., toEye.y * 4.);
        vec2 framing = abs(fract(reflected) - .5);
        float sash = (1. - smoothstep(.17, .22, framing.x)) * (1. - smoothstep(.26, .32, framing.y));
        vec3 opposite = mix(vec3(.32, .33, .31), vec3(.075, .106, .15), sash);
        totalEmissiveRadiance += opposite * shopView * (.07 + .34 * glancing) * (1. - streetNight);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .75, .48)
          * (.12 * shopView + streetNight * (.3 + 1.3 * shopView));`,
      );
  };
  panels.name = "Lisbon shops";
  panels.count = 0;
  panels.receiveShadow = true;
  panels.frustumCulled = false;
  return { panels, rects };
}

/**
 * Hangs the modelled facade parts on the walls round the player, over the same
 * windows the wall shader draws from the atlas, and furnishes the roofs of every
 * near tile.
 */
export function createFrontages(scene: Scene, night: { value: number }) {
  const batches = new Map<string, PartBatch>();
  const { panels, rects } = shopPanels(night);
  scene.add(panels);
  const signs = createSignBoards(scene, night);
  let boards: NameBoard[] = [];
  let version = 0;
  const loader = new GLTFLoader();
  const material = partMaterial(night);
  for (const url of [facadesUrl, towerUrl])
    void loader
      .loadAsync(url)
      .then(({ scene: root }) => {
        for (const part of [...root.children]) {
          const name = url === towerUrl ? "torreao" : part.name;
          const batch = new PartBatch(name, bakePart(part), material, CASTS.test(name));
          batches.set(name, batch);
          scene.add(batch.mesh);
        }
        version++;
      })
      .catch((error: unknown) => console.warn(`Facade parts ${url} were skipped`, error));

  const panelMatrix = panels.instanceMatrix.array as Float32Array;
  function panel(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    w: number,
    h: number,
    trade: number,
    view: boolean,
  ) {
    if ((panels.count + 1) * 16 > panelMatrix.length) return;
    const at = panels.count++;
    panelMatrix.set([nz * w, 0, -nx * w, 0, 0, h, 0, 0, nx, 0, nz, 0, x, y, z, 1], at * 16);
    const row = 1 / SHOP_ROWS;
    const top = 1 - Math.floor(trade / 4) * row;
    const split = top - row * SIGN_SHARE;
    if (view) rects.setXYZW(at, (trade % 4) * 0.25, top - row, 0.25, split - top + row);
    else rects.setXYZW(at, (trade % 4) * 0.25, split, 0.25, top - split);
  }

  function strip(name: string, front: Front, from: number, to: number, y: number) {
    const { x, z, nx, nz, width } = front;
    const middle = (from + to) / 2 - width / 2;
    batches
      .get(name)
      ?.add(
        x + nz * middle,
        front.y + y,
        z - nx * middle,
        nx,
        nz,
        to - from,
        1,
        1,
        front.roof,
        front.wall,
      );
  }

  function decorate(front: Front, focus: Vec2) {
    const { x, z, nx, nz, width, height, code, storeys, seed, flags } = front;
    const across = (focus.x - x) * nz - (focus.z - z) * nx;
    const out = (focus.x - x) * nx + (focus.z - z) * nz;
    const left = front.from - width / 2;
    const right = front.to - width / 2;
    const aside = Math.max(0, left - across, across - right);
    if (out < -3 || out * out + aside * aside > STRIPS ** 2) return;
    const wall = layoutWall(code, storeys, width, height);
    const classical = code === 0 || code === 2 || code === 8;
    if (code !== 5 && code !== 7) {
      if (classical || code === 6) strip("cornice", front, front.from, front.to, height);
      if (front.pitched) strip("eave", front, front.from, front.to, height + 0.02);
      else if (code !== 6) strip("coping", front, front.from, front.to, height + 0.85);
    }
    if (classical && width > 3)
      strip(
        "band",
        front,
        front.from,
        front.to,
        wall.ground + wall.storey * streetStorey(wall, front.pavement + (front.slope * width) / 2),
      );
    if (out > MIDDLE) return;

    const wood = woods[joineryOf(seed)]!;
    for (let bay = 0; bay < wall.bays; bay++) {
      const u = (bay + 0.5) * wall.span;
      if (u < front.from || u >= front.to) continue;
      const centre = u - width / 2;
      const distance = Math.hypot(centre - across, out);
      if (distance > MIDDLE) continue;
      const px = x + nz * centre;
      const pz = z - nx * centre;
      const pavement = front.pavement + front.slope * u;
      const street = streetStorey(wall, pavement);
      for (let storey = street; storey < storeys; storey++) {
        const cell = cellAt(wall, bay, storey, pavement, seed, flags);
        if (!cell) continue;
        const shop =
          cell.name in SHOPFRONTS ? SHOPFRONTS[cell.name as keyof typeof SHOPFRONTS] : undefined;
        if (!shop && distance > NEAR && !cell.name.includes("balcony")) continue;
        const batch = batches.get(cell.name);
        if (!batch) continue;
        const y = front.y + cell.y;
        // A shop has one trade along its whole front, in pairs of bays.
        const run = front.shops?.find(({ from, to }) => bay >= from && bay < to);
        const trade = run?.place.trade ?? (seed * 7 + Math.floor(bay / 2) * 5) % SHOP_COUNT;
        const paint = run ? linear(run.place.paint) : paints[trade % 4]!;
        batch.add(px, y, pz, nx, nz, cell.scaleX, cell.scaleY, 1, shop ? paint : wood, front.wall);
        if (!shop) continue;
        for (const [[w, low, high, lift], view] of [
          [shop.view, true],
          [shop.sign, false],
        ] as const) {
          if (!view && (run || (bay % 2 && wall.bays > 1))) continue;
          panel(
            px + nx * lift,
            y + ((low + high) / 2) * cell.scaleY,
            pz + nz * lift,
            nx,
            nz,
            w * cell.scaleX,
            (high - low) * cell.scaleY,
            trade,
            view,
          );
        }
        if (run && bay === Math.floor((run.from + run.to - 1) / 2)) {
          // One board across every bay the shop has.
          const [w, low, high, lift] = shop.sign;
          const middle = ((run.from + run.to) / 2) * wall.span - width / 2;
          boards.push({
            x: x + nz * middle + nx * (lift + 0.03),
            y: y + ((low + high) / 2) * cell.scaleY,
            z: z - nx * middle + nz * (lift + 0.03),
            nx,
            nz,
            width: (run.to - run.from - 1) * wall.span + w * cell.scaleX,
            height: (high - low) * cell.scaleY,
            name: run.place.name,
            paint: run.place.paint,
            ink: run.place.ink,
          });
        }
        if ((seed + Math.floor(bay / 2)) % 5 === 0 && cell.scaleY > 0.86)
          batches
            .get("awning")
            ?.add(
              px + nx * 0.12,
              y + shop.awning[1] * cell.scaleY,
              pz + nz * 0.12,
              nx,
              nz,
              shop.awning[0] * cell.scaleX,
              1,
              1,
              paint,
              WHITE,
            );
        else if ((seed + bay) % 7 === 3 && cell.scaleY > 0.86) {
          const side = 0.46 * wall.span;
          batches
            .get("sign")
            ?.add(
              px + nz * side,
              y + 3.45 * cell.scaleY,
              pz - nx * side,
              nx,
              nz,
              1,
              1,
              1,
              paint,
              WHITE,
            );
        }
      }
    }
  }

  function furnish({ part, x, y, z, nx, nz, scale, wall, roof }: RoofItem) {
    const batch = batches.get(part);
    if (!batch) return;
    const [sx, sy, sz] = scale;
    if (part !== "torreao") return batch.add(x, y, z, nx, nz, sx, sy, sz, roof, wall);
    // One modelled side, set round the square. Opposite sides share a scale.
    for (const [fx, fz, w, d] of [
      [nx, nz, sx, sz],
      [nz, -nx, sz, sx],
      [-nx, -nz, sx, sz],
      [-nz, nx, sz, sx],
    ] as const)
      batch.add(x, y, z, fx, fz, w, sy, d, WHITE, WHITE);
  }

  let lastX = Infinity,
    lastZ = Infinity,
    lastRevision = -1,
    lastVersion = -1;
  return (
    focus: Vec2,
    revision: number,
    tiles: ReadonlyMap<
      string,
      { fronts?: Front[]; items?: readonly RoofItem[]; boards?: readonly NameBoard[] }
    >,
  ) => {
    if (
      lastRevision === revision &&
      lastVersion === version &&
      (lastX - focus.x) ** 2 + (lastZ - focus.z) ** 2 < 12 ** 2
    )
      return;
    lastRevision = revision;
    lastVersion = version;
    lastX = focus.x;
    lastZ = focus.z;
    panels.count = 0;
    boards = [];
    for (const batch of batches.values()) batch.begin();
    for (const tile of tiles.values()) {
      if (tile.fronts) for (const front of tile.fronts) decorate(front, focus);
      if (tile.items) for (const piece of tile.items) furnish(piece);
      for (const board of tile.boards ?? [])
        if (Math.hypot(board.x - focus.x, board.z - focus.z) < (board.height > 0.6 ? 280 : 120))
          boards.push(board);
    }
    for (const batch of batches.values()) batch.end();
    panels.instanceMatrix.needsUpdate = rects.needsUpdate = true;
    signs.show(boards, focus);
  };
}
