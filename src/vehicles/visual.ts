import { buildCompact } from "./compact";
import * as THREE from "three";
import { beaconIntensity } from "./beacon";
import type { Vec3, VehicleType } from "../contracts";
import scooter from "../art/scooter.json";
import tuktuk from "../art/tuktuk.json";
import {
  buildSculptedBody,
  fitArt,
  mergeByMaterial,
  type BodyStyle,
  type SculptedBody,
} from "./body";
import { createBulletVisual, type BulletResult, type BulletStrike } from "./bullet-visual";
import { createDamageVisual } from "./damage-visual";
import { overEngine } from "./gunfire";
import { vehicleSpec, type VehicleSpec, type VehicleWheelSpec } from "./specs";
import type { VehicleHandle, VehiclePose } from "./vehicle";

/**
 * Original low-poly fleet. The private hatchback and classic saloon share
 * physics and wheel placement while using different bodies and paint.
 */

export interface VehicleVisualWheel {
  readonly pivot: THREE.Group;
  readonly spin: THREE.Group;
  readonly radius: number;
}

export interface VehicleVisual {
  /** Classic private saloon on the compact chassis, retained after a repaint. */
  readonly sedan?: boolean;
  readonly group: THREE.Group;
  readonly wheels: readonly VehicleVisualWheel[];
  readonly lamps: readonly [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  /** Lamp glow: 0 off, 1 dipped beam. Brake lamps brighten with `braking`. */
  setLights(headlights: number, braking?: boolean, street?: number): void;
  readonly beamStrength: number;
  setBeacon?(time: number | undefined): void;
  /** Show or hide the seated cabin occupants. */
  setDriverVisible?(visible: boolean): void;
  /** Repaints the body and roof panels (R7 C10 repaint garages). */
  setPaint?(colour: number): void;
  /** Current body colour as 0xRRGGBB. */
  paintColour?(): number;
  updateDamage(vehicle: VehicleHandle, delta: number): void;
  /** Where a world-space ray meets the drawn car. */
  strike(ray: THREE.Ray, range: number): BulletStrike | undefined;
  /** Distance to the box round the car, for aiming at it every frame. */
  boxDistance(ray: THREE.Ray, range: number): number | undefined;
  /** Marks, cracks or breaks what a strike met. */
  bulletHit(strike: BulletStrike): BulletResult;
  readonly bulletDamage: {
    readonly marks: number;
    readonly broken: number;
    readonly cracked: number;
  };
  dispose(): void;
}

/**
 * Optional shared reflection environment for paint and glass, normally a
 * PMREM of the sky. Set it once the renderer exists; later visuals pick it
 * up and `setVehicleReflections` scales it with daylight.
 */
let reflectionEnvironment: THREE.Texture | null = null;
let reflectionIntensity = 1;
const paintWetness = { value: 0 };
let applyStreetLights: ((material: THREE.Material) => void) | undefined;
export function setVehicleLighting(apply: typeof applyStreetLights) {
  applyStreetLights = apply;
}
const reflectiveMaterials = new Set<THREE.MeshStandardMaterial>();

export function setVehicleEnvironment(texture: THREE.Texture | null): void {
  if (reflectionEnvironment === texture) return;
  reflectionEnvironment = texture;
  for (const material of reflectiveMaterials) {
    material.envMap = texture;
    material.needsUpdate = true;
  }
}

export function setVehicleReflections(intensity: number, wetness = 0): void {
  paintWetness.value = wetness;
  reflectionIntensity = intensity;
  for (const material of reflectiveMaterials) {
    material.envMapIntensity = intensity * ((material.userData.envScale as number) ?? 1);
  }
}

function reflective<T extends THREE.MeshStandardMaterial>(material: T, scale = 1): T {
  if (material instanceof THREE.MeshPhysicalMaterial) addPaintWear(material);
  material.userData.envScale = scale;
  material.envMap = reflectionEnvironment;
  material.envMapIntensity = reflectionIntensity * scale;
  applyStreetLights?.(material);
  reflectiveMaterials.add(material);
  return material;
}

export function createDistantPaint() {
  const paint = reflective(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 }),
  );
  paint.addEventListener("dispose", () => reflectiveMaterials.delete(paint));
  return paint;
}

export interface VehicleVisualOptions {
  readonly privateCompact?: boolean;
  /** Stable traffic identity. Unspecified leaves the player's original colour alone. */
  readonly appearanceId?: string;
  /** Restore a stored private saloon without relying on the original spawn ID. */
  readonly sedan?: boolean;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  /** Traffic riders are baked into the shell. Parked bikes seat a rider on entry. */
  readonly rider?: { readonly jacket: number; readonly helmet: number };
  /** A delivery box on a scooter's rack. */
  readonly cargo?: boolean;
  /** Show seated occupants in enclosed cars (traffic). Owned parked cars start empty. */
  readonly driver?: boolean;
}

interface Paint {
  readonly chrome: THREE.MeshStandardMaterial;
  readonly body: THREE.MeshStandardMaterial;
  readonly roof: THREE.MeshStandardMaterial;
  readonly trim: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  readonly accent: THREE.MeshStandardMaterial;
  readonly tire: THREE.MeshStandardMaterial;
  readonly hub: THREE.MeshStandardMaterial;
  readonly occupant: THREE.MeshStandardMaterial;
  readonly skin: THREE.MeshStandardMaterial;
  readonly headlight: THREE.MeshStandardMaterial;
  readonly taillight: THREE.MeshStandardMaterial;
}

const warmBounce = new THREE.Color("#ffd697");

/** Original procedural paint wear: road film concentrates low on the shell and
 * breaks into small stone-chip speckles, without a texture asset. */
function addPaintWear(material: THREE.MeshPhysicalMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paintWetness = paintWetness;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCarPaintPosition;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCarPaintPosition = transformed;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float paintWetness;\nvarying vec3 vCarPaintPosition;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 paintCell = floor(vCarPaintPosition * vec3(31.0, 37.0, 29.0));
        float paintNoise = fract(sin(dot(paintCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float roadFilm = 1.0 - smoothstep(-0.48, 0.18, vCarPaintPosition.y);
        float chips = step(0.91, paintNoise) * roadFilm;
        diffuseColor.rgb *= 1.0 - roadFilm * (0.035 + 0.045 * paintNoise);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.17, 0.145), chips * 0.1);
        diffuseColor.rgb *= 1.0 - 0.13 * paintWetness;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.16, paintWetness);
        roughnessFactor += 0.09 * roadFilm * paintNoise;`,
      )
      .replace(
        "#include <clearcoat_normal_fragment_maps>",
        `#include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          // Filter fine flakes and shallow lacquer undulations by their pixel footprint.
          float paintPixel=length(fwidth(vCarPaintPosition));
          float flakeFade=1.0-smoothstep(0.001,0.004,paintPixel);
          float peelFade=1.0-smoothstep(0.003,0.013,paintPixel);
          vec3 flakeCell=floor(vCarPaintPosition*285.);
          vec3 flakes=fract((flakeCell*0.1031+flakeCell.yzx*0.317)*dot(fract(flakeCell*.1031),vec3(19.2,33.3,12.7)))-.5;
          vec3 peel=sin(vCarPaintPosition.zxy*406.+sin(vCarPaintPosition.yzx*257.));
          vec3 grain=mat3(viewMatrix)*(flakes*.036*flakeFade+peel*.006*peelFade);
          clearcoatNormal=normalize(clearcoatNormal+grain*(1.-paintWetness*.68));
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "lisboa-car-paint-wear-v2";
}

function makePaint(spec: VehicleSpec): Paint {
  return {
    chrome: reflective(
      new THREE.MeshStandardMaterial({ color: 0xc9cdd0, roughness: 0.18, metalness: 1 }),
      0.9,
    ),
    body: reflective(
      new THREE.MeshPhysicalMaterial({
        color: spec.bodyColor,
        roughness: 0.36,
        metalness: 0.1,
        clearcoat: 0.9,
        clearcoatRoughness: 0.07,
      }),
    ),
    roof: reflective(
      new THREE.MeshPhysicalMaterial({
        color: spec.roofColor,
        roughness: 0.38,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
      }),
    ),
    trim: new THREE.MeshStandardMaterial({ color: spec.trimColor, roughness: 0.72 }),
    glass: reflective(
      new THREE.MeshStandardMaterial({
        color: spec.glassColor,
        roughness: 0.22,
        metalness: 0.04,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      1.2,
    ),
    accent: new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.6 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 0.95 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x9aa3a5, roughness: 0.32, metalness: 0.68 }),
    occupant: new THREE.MeshStandardMaterial({ color: 0x243038, roughness: 0.88 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xb98464, roughness: 0.72 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf4e8c2,
      emissive: 0xfff1cf,
      emissiveIntensity: 0.05,
      roughness: 0.3,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x8e2a24,
      emissive: 0xff130b,
      emissiveIntensity: 0.08,
    }),
  };
}

type CycleType = "motorbike" | "tuktuk";
const isCycle = (type: VehicleType): type is CycleType => type === "motorbike" || type === "tuktuk";
const CYCLE_ART = { motorbike: scooter, tuktuk } as const;

/** Jacket and helmet colours for whoever is riding. */
function riderPaints(paint: Paint, colours: { readonly jacket: number; readonly helmet: number }) {
  return {
    ...paint,
    jacket: new THREE.MeshStandardMaterial({ color: colours.jacket, roughness: 0.85 }),
    helmet: new THREE.MeshStandardMaterial({ color: colours.helmet, roughness: 0.35 }),
  };
}

/** Fork and mudguard, hung on the steered wheel so they turn and dive with it. */
function addFork(wheel: VehicleVisualWheel, spec: VehicleSpec, paint: Paint, type: CycleType) {
  const fork = new THREE.Group();
  fork.name = "vehicle:fork";
  fitArt(fork, spec, { ...paint }, CYCLE_ART[type], { group: "front" });
  // The art stands on the road; bring its axle to the pivot's origin.
  for (const part of fork.children) part.position.sub(wheel.pivot.position);
  mergeByMaterial(fork);
  wheel.pivot.add(fork);
}

/** A narrow wheel seen from both sides: round tyre, dished rim, split spokes and a disc. */
function makeCycleWheel(
  wheel: VehicleWheelSpec,
  spec: VehicleSpec,
  paint: Paint,
): VehicleVisualWheel {
  const pivot = new THREE.Group();
  pivot.position.set(wheel.x, wheel.y - spec.suspension.restLength, wheel.z);
  const spin = new THREE.Group();
  pivot.add(spin);
  const r = wheel.radius;
  const half = spec.type === "tuktuk" ? 0.068 : 0.058;
  const revolve = (profile: readonly (readonly [number, number])[], material: THREE.Material) => {
    const geometry = new THREE.LatheGeometry(
      profile.map(([radius, across]) => new THREE.Vector2(radius * r, across * half)),
      16,
    );
    geometry.rotateZ(Math.PI / 2);
    spin.add(new THREE.Mesh(geometry, material));
  };
  revolve(
    [
      [0.7, -0.72],
      [0.84, -1],
      [0.95, -0.72],
      [1, 0],
      [0.95, 0.72],
      [0.84, 1],
      [0.7, 0.72],
    ],
    paint.tire,
  );
  revolve(
    [
      [0.6, 0.66],
      [0.72, 0.78],
      [0.64, 0],
      [0.72, -0.78],
      [0.6, -0.66],
      [0.6, 0.66],
    ],
    paint.hub,
  );
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.17, half * 1.9, 8).rotateZ(Math.PI / 2);
  spin.add(new THREE.Mesh(hub, paint.hub));
  for (let spoke = 0; spoke < 5; spoke++) {
    const angle = (spoke / 5) * Math.PI * 2;
    for (const splay of [-0.17, 0.17]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(half * 0.8, r * 0.48, r * 0.075), paint.hub);
      const at = angle + splay * 0.6;
      arm.position.set(0, Math.cos(at) * r * 0.38, Math.sin(at) * r * 0.38);
      arm.rotation.x = angle + splay;
      spin.add(arm);
    }
  }
  revolve(
    [
      [0.24, 1.08],
      [0.46, 1.08],
      [0.46, 0.98],
    ],
    paint.chrome,
  );
  mergeByMaterial(spin);
  return { pivot, spin, radius: r };
}

function makeWheel(
  wheel: VehicleWheelSpec,
  spec: VehicleSpec,
  paint: Paint,
  detailed = false,
): VehicleVisualWheel {
  const pivot = new THREE.Group();
  pivot.position.set(wheel.x, wheel.y - spec.suspension.restLength, wheel.z);
  const spin = new THREE.Group();
  pivot.add(spin);
  const width = spec.type === "bus" ? 0.3 : detailed ? 0.205 : 0.24;
  const outer = Math.sign(wheel.x) || 1;
  // One hollow casing instead of a solid cylinder covering the rotor.
  {
    const r = wheel.radius;
    const half = width / 2;
    const casing = new THREE.LatheGeometry(
      [
        new THREE.Vector2(r * 0.55, -half),
        new THREE.Vector2(r * 0.98, -half * 0.86),
        new THREE.Vector2(r * 1.02, 0),
        new THREE.Vector2(r * 0.98, half * 0.86),
        new THREE.Vector2(r * 0.55, half),
      ],
      detailed ? 48 : 18,
    );
    casing.rotateZ(Math.PI / 2);
    spin.add(new THREE.Mesh(casing, paint.tire));
  }
  const faceX = outer * width * 0.5;
  if (detailed) {
    for (const ratio of [0.672, 0.884, 0.934]) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(wheel.radius * ratio, 0.0035, 4, 48),
        paint.tire,
      );
      band.position.x = outer * (width * 0.5 - (ratio - 0.55) * 0.039);
      band.rotation.y = Math.PI / 2;
      spin.add(band);
    }
    for (let i = 0; i < 48; i++) {
      const angle = (Math.PI * i) / 24;
      for (const side of [-1, 1]) {
        const tread = new THREE.Mesh(new THREE.BoxGeometry(0.091, 0.009, 0.023), paint.tire);
        tread.rotation.order = "XYZ";
        tread.rotation.x = angle;
        tread.rotation.y = side * 0.28;
        tread.position.set(
          side * 0.053,
          Math.cos(angle) * wheel.radius * 1.012,
          Math.sin(angle) * wheel.radius * 1.012,
        );
        spin.add(tread);
      }
    }
  }
  // The disc spins with the wheel. The caliper follows steering only.
  {
    const rotor = new THREE.Mesh(
      new THREE.CircleGeometry(wheel.radius * (detailed ? 0.438 : 0.38), detailed ? 40 : 20),
      detailed ? paint.chrome : paint.hub,
    );
    rotor.rotation.y = (outer * Math.PI) / 2;
    rotor.position.x = outer * (width * 0.23 + 0.013);
    spin.add(rotor);
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.105, 0.07), paint.trim);
    caliper.position.set(outer * width * 0.29, wheel.radius * 0.12, wheel.radius * 0.19);
    caliper.rotation.x = -0.32;
    pivot.add(caliper);
  }
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(
      wheel.radius * 0.54,
      wheel.radius * 0.065,
      detailed ? 8 : 4,
      detailed ? 48 : 12,
    ),
    paint.hub,
  );
  rimRing.rotation.y = Math.PI / 2;
  rimRing.position.x = faceX;
  spin.add(rimRing);
  const hubCap = new THREE.Mesh(new THREE.CircleGeometry(wheel.radius * 0.18, 16), paint.hub);
  hubCap.rotation.y = (outer * Math.PI) / 2;
  hubCap.position.x = faceX + outer * 0.004;
  spin.add(hubCap);
  // The sculpted shells wrap their arches around the tyre, so tuck it inside.
  spin.position.x = outer * (spec.type === "bus" ? 0.02 : -0.022);
  for (let spoke = 0; spoke < 8; spoke++) {
    const angle = (spoke / 8) * Math.PI * 2;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.028, wheel.radius * 0.49, 0.038), paint.hub);
    bar.position.x = faceX - outer * 0.006;
    bar.position.y = Math.cos(angle) * wheel.radius * 0.27;
    bar.position.z = Math.sin(angle) * wheel.radius * 0.27;
    bar.rotation.x = angle;
    spin.add(bar);
  }
  mergeByMaterial(spin);
  return { pivot, spin, radius: wheel.radius };
}

// A small fixed palette bounds the number of traffic LOD geometries.
/**
 * Render layer the temporal anti-aliasing pass draws motion vectors from. The
 * vehicle library may not import the renderer, so the number is repeated here;
 * `src/rendering/motion-vectors.test.ts` holds both in step.
 */
export const VEHICLE_MOTION_LAYER = 9;

const COMPACT_PAINT = [
  0x47617e, 0x975539, 0xd0c8b5, 0x506048, 0xcaa042, 0x8e3233, 0xacc5bb, 0x3e4651,
];
export function compactAppearance(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  const index = (hash >>> 0) % COMPACT_PAINT.length;
  return { sedan: index < 3, colour: COMPACT_PAINT[index]! };
}

export function createVehicleVisual(
  type: VehicleType,
  options: VehicleVisualOptions = {},
): VehicleVisual {
  const spec = vehicleSpec(type);
  const group = new THREE.Group();
  group.name = `vehicle-${type}`;
  const paint = makePaint(spec);
  const detailed = Boolean(options.privateCompact && type === "hatchback" && !options.sedan);
  if (detailed) {
    paint.glass.opacity = 0.34;
    paint.body.metalness = 0.34;
    paint.body.roughness = 0.28;
  }
  const appearance =
    type === "hatchback" && options.appearanceId
      ? compactAppearance(options.appearanceId)
      : undefined;
  const sedan = type === "hatchback" && (options.sedan ?? appearance?.sedan ?? false);
  group.userData.sedan = sedan;
  if (appearance || sedan) {
    const colour = appearance?.colour ?? COMPACT_PAINT[0]!;
    paint.body.color.setHex(colour);
    paint.roof.color.setHex(colour);
    if (sedan) {
      paint.body.roughness = paint.roof.roughness = 0.54;
      paint.accent.color.setHex(0xf7a62f);
    }
  }
  // A hot centre behind a ribbed red diffuser. Only the core crosses the
  // existing bloom threshold, so the lens keeps a visible darker rim.
  paint.taillight.userData.tailLens = true;
  paint.taillight.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 tailUv;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntailUv=uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 tailUv;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
      vec2 axis=tailUv*2.0-1.0;
      float core=exp(-dot(axis*axis,vec2(2.4,5.0)));
      float lens=0.006+0.035*exp(-dot(axis,axis))+core*0.9;
      totalEmissiveRadiance *= vec3(1.0,1.0+core*8.0,1.0+core*2.5)*lens*(0.82+0.18*cos(tailUv.y*44.0));
      `,
      );
  };
  let playerRider: THREE.Group | undefined;
  const riders: THREE.Material[] = isCycle(type) ? [paint.skin] : [];
  let body: SculptedBody | undefined;
  let beacon: VehicleVisual["setBeacon"];
  const shell = new THREE.Group();
  if (isCycle(type)) {
    const art = CYCLE_ART[type];
    fitArt(shell, spec, { ...paint }, art, { group: "shell" });
    if (options.rider) {
      const riding = riderPaints(paint, options.rider);
      riders.push(riding.jacket, riding.helmet);
      fitArt(shell, spec, riding, art, { group: "rider" });
      // Traffic tuk-tuks are out on a tour. A parked or player's one is empty.
      if (type === "tuktuk") fitArt(shell, spec, riding, art, { group: "guests" });
    }
    if (options.cargo && type === "motorbike")
      fitArt(shell, spec, { ...paint }, art, { group: "box" });
    mergeByMaterial(shell);
    shell.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = options.castShadow ?? false;
        object.receiveShadow = options.receiveShadow ?? false;
      }
    });
    group.add(shell);
  } else {
    const style: BodyStyle =
      type === "van"
        ? "van"
        : type === "bus"
          ? "bus"
          : sedan
            ? "classic"
            : type === "hatchback"
              ? "hatchback"
              : "sedan";
    body = detailed ? buildCompact(spec, paint) : buildSculptedBody(spec, style, paint);
    group.add(body.group);
    if (type === "taxi") addTaxiSign(body, paint);
    if (type === "police") beacon = addPoliceBar(body, paint, spec);
    if (type === "taxi" || type === "police") mergeByMaterial(body.group);
    body.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = options.castShadow ?? false;
        object.receiveShadow = options.receiveShadow ?? false;
      }
    });
    if (body.cabin) body.cabin.visible = options.driver ?? false;
  }
  const wheels = spec.wheels.map((wheel) => {
    const visual = isCycle(type)
      ? makeCycleWheel(wheel, spec, paint)
      : makeWheel(wheel, spec, paint, detailed);
    if (isCycle(type) && wheel.steer) addFork(visual, spec, paint, type);
    group.add(visual.pivot);
    return visual;
  });
  const bullets = createBulletVisual(
    group,
    wheels,
    spec.halfExtents,
    {
      glass: paint.glass,
      lamps: [paint.headlight, paint.taillight],
      housings: [paint.chrome, paint.trim],
      tyre: paint.tire,
      people: riders,
      soft: [paint.occupant],
    },
    (point) => overEngine(spec, point),
    (mesh) => {
      mesh.layers.enable(VEHICLE_MOTION_LAYER);
      reflective(mesh.material as THREE.MeshStandardMaterial, 0.85);
    },
  );
  const damage = createDamageVisual(
    group,
    body?.group ?? shell,
    spec.halfExtents.x,
    spec.halfExtents.z,
    bullets.dent,
  );
  let repairs = 0;
  // Vehicles move through the world, so temporal AA needs their own motion.
  group.traverse((child) => child.layers.enable(VEHICLE_MOTION_LAYER));
  return {
    group,
    wheels,
    lamps: [paint.headlight, paint.taillight],
    sedan,
    updateDamage(vehicle: VehicleHandle, delta: number) {
      if (vehicle.repairs !== repairs) {
        repairs = vehicle.repairs;
        bullets.repair();
      }
      for (const [index, wheel] of wheels.entries())
        // The carcass spreads under the rim; the road hides what sinks into it.
        wheel.spin.scale.x = vehicle.flats[index] ? 1.16 : 1;
      damage.update(vehicle, delta);
    },
    strike: bullets.strike,
    get beamStrength() {
      return bullets.beamStrength;
    },
    boxDistance: bullets.boxDistance,
    bulletHit: bullets.hit,
    get bulletDamage() {
      return bullets.state;
    },
    setBeacon: beacon,
    setDriverVisible(visible: boolean) {
      if (body?.cabin) body.cabin.visible = visible;
      if (visible && !options.rider && !playerRider && isCycle(type)) {
        playerRider = new THREE.Group();
        playerRider.name = "vehicle:rider";
        const riding = riderPaints(paint, { jacket: 0x64705c, helmet: 0xf0e3c9 });
        riders.push(riding.jacket, riding.helmet);
        fitArt(playerRider, spec, riding, CYCLE_ART[type], { group: "rider" });
        mergeByMaterial(playerRider);
        playerRider.traverse((object) => {
          object.castShadow = options.castShadow ?? false;
          object.receiveShadow = options.receiveShadow ?? false;
          object.layers.enable(VEHICLE_MOTION_LAYER);
        });
        group.add(playerRider);
      }
      if (playerRider) playerRider.visible = visible;
    },
    setPaint(colour: number) {
      paint.body.color.setHex(colour);
      paint.roof.color.setHex(colour);
    },
    paintColour() {
      return paint.body.color.getHex();
    },
    setLights(headlights: number, braking = false, street = 0) {
      paint.body.emissiveIntensity = paint.roof.emissiveIntensity = street;
      if (street > 0) {
        paint.body.emissive
          .copy(paint.body.color)
          .multiplyScalar(0.22)
          .addScalar(0.009)
          .multiply(warmBounce);
        paint.roof.emissive
          .copy(paint.roof.color)
          .multiplyScalar(0.28)
          .addScalar(0.01)
          .multiply(warmBounce);
      }
      paint.headlight.emissiveIntensity = 0.04 + 0.78 * headlights;
      paint.taillight.emissiveIntensity = braking ? 3.4 : 0.06 + 1.8 * headlights;
    },
    dispose() {
      damage.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      // Some models omit a roof or glazing. Those unused paints are
      // still in the global reflection registry and must be released too.
      const materials = new Set<THREE.Material>(Object.values(paint));
      group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        const material = object.material;
        if (Array.isArray(material)) for (const item of material) materials.add(item);
        else materials.add(material);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) reflectiveMaterials.delete(material);
        material.dispose();
      }
    },
  };
}

function addTaxiSign(body: SculptedBody, paint: Paint): void {
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.2), paint.accent);
  sign.position.set(0, body.roofY + 0.1, 0.05);
  body.group.add(sign);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.21), paint.headlight);
  glow.position.set(0, body.roofY + 0.11, 0.05);
  body.group.add(glow);
}

function addPoliceBar(body: SculptedBody, paint: Paint, spec: VehicleSpec) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.26), paint.trim);
  bar.position.set(0, body.roofY + 0.07, 0.05);
  body.group.add(bar);
  const lights = [-1, 1].map((side) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0x1669bd,
      emissive: 0x2488ff,
      emissiveIntensity: 0.1,
    });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.11, 0.22), material);
    lamp.position.set(side * 0.3, body.roofY + 0.12, 0.05);
    body.group.add(lamp);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.15, 1.48), paint.accent);
    stripe.position.set(side * spec.halfExtents.x, 0.02, 0.08);
    body.group.add(stripe);
    return material;
  });
  return (time: number | undefined) => {
    lights.forEach((lamp, index) => {
      lamp.emissiveIntensity = beaconIntensity(time, index as 0 | 1);
    });
  };
}

/** Applies a physics pose to the visual group and its wheel pivots. */
export function syncVehicleVisual(visual: VehicleVisual, pose: VehiclePose): void {
  visual.group.position.set(pose.position.x, pose.position.y, pose.position.z);
  visual.group.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
  for (let index = 0; index < visual.wheels.length; index++) {
    const wheelVisual = visual.wheels[index];
    const wheelPose = pose.wheels[index];
    if (!wheelVisual || !wheelPose) continue;
    wheelVisual.pivot.position.set(
      wheelPose.spec.x,
      wheelPose.spec.y - wheelPose.suspensionLength,
      wheelPose.spec.z,
    );
    wheelVisual.pivot.rotation.y = wheelPose.steering;
    wheelVisual.spin.rotation.x = wheelPose.rotation;
  }
}

export interface ChaseCameraOptions {
  readonly distance?: number;
  readonly height?: number;
  readonly lookAhead?: number;
  readonly lookHeight?: number;
}

export interface ChaseCameraTargets {
  readonly position: Vec3;
  readonly target: Vec3;
}

export function chaseCameraTargets(
  pose: VehiclePose,
  options: ChaseCameraOptions = {},
): ChaseCameraTargets {
  const distance = options.distance ?? 7.2;
  const height = options.height ?? 3.4;
  const lookAhead = options.lookAhead ?? 2.4;
  const lookHeight = options.lookHeight ?? 1.1;
  const ground = pose.groundPosition;
  return {
    position: {
      x: ground.x - pose.forward.x * distance,
      y: ground.y + height,
      z: ground.z - pose.forward.z * distance,
    },
    target: {
      x: ground.x + pose.forward.x * lookAhead,
      y: ground.y + lookHeight,
      z: ground.z + pose.forward.z * lookAhead,
    },
  };
}
