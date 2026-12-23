import { buildCompact } from "./compact";
import * as THREE from "three";
import { beaconIntensity } from "./beacon";
import type { Vec3, VehicleType } from "../contracts";
import { buildSculptedBody, mergeByMaterial, type BodyStyle, type SculptedBody } from "./body";
import { createDamageVisual } from "./damage-visual";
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
  /** Lamp glow: 0 off, 1 dipped beam. Brake lamps brighten with `braking`. */
  setLights(headlights: number, braking?: boolean, street?: number): void;
  setBeacon?(time: number | undefined): void;
  /** Show or hide the seated cabin occupants. */
  setDriverVisible?(visible: boolean): void;
  /** Repaints the body and roof panels (R7 C10 repaint garages). */
  setPaint?(colour: number): void;
  /** Current body colour as 0xRRGGBB. */
  paintColour?(): number;
  updateDamage(vehicle: VehicleHandle, delta: number): void;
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

function box(
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotationX = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rotationX;
  return mesh;
}

function addMotorbikeBody(
  group: THREE.Group,
  spec: VehicleSpec,
  paint: Paint,
  options: VehicleVisualOptions,
): void {
  const { y: hy, z: hz } = spec.halfExtents;
  group.add(box(0.4, 0.19, 1.22, paint.body, 0, -0.02, 0));
  group.add(box(0.48, 0.33, 0.55, paint.roof, 0, hy * 0.64, hz * 0.36));
  group.add(box(0.43, 0.09, 0.43, paint.trim, 0, hy * 1.18, hz * 0.31));
  group.add(box(0.39, 0.47, 0.14, paint.body, 0, hy * 0.76, -hz * 0.53));
  group.add(box(0.095, 0.58, 0.1, paint.trim, 0, 0.499, -0.429, 0.46));
  group.add(box(0.65, 0.053, 0.065, paint.trim, 0, 0.748, -0.29));
  group.add(box(0.32, 0.08, 0.28, paint.body, 0, 0.738, -0.423));
  group.add(box(0.25, 0.095, 0.044, paint.taillight, 0, 0.18, 0.659));
  group.add(box(0.08, 0.34, 0.55, paint.trim, 0, hy * 0.2, -hz * 0.42));
  group.add(box(0.22, 0.094, 0.044, paint.headlight, 0, 0.738, -0.562));
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

/**
 * Original open three-wheeler: low tub, nose fairing over the single front
 * wheel, a driver's saddle, a rear bench for two and a cream canopy on posts.
 */
function addTuktukBody(group: THREE.Group, spec: VehicleSpec, paint: Paint): void {
  const { x: hx, z: hz } = spec.halfExtents;
  group.add(box(hx * 1.9, 0.26, hz * 1.78, paint.body, 0, -0.14, 0.12));
  group.add(box(0.62, 0.56, 0.34, paint.body, 0, 0.12, -hz * 0.84));
  group.add(box(0.3, 0.07, 0.52, paint.trim, 0, -0.02, -hz * 0.71));
  group.add(box(0.18, 0.12, 0.05, paint.headlight, 0, 0.3, -hz * 0.97));
  group.add(box(0.86, 0.05, 0.05, paint.trim, 0, 0.5, -hz * 0.74));
  const screen = box(1, 0.46, 0.03, paint.glass, 0, 0.66, -hz * 0.68, -0.2);
  group.add(screen);
  // Driver's saddle and the passengers' bench with its back.
  group.add(box(0.5, 0.12, 0.42, paint.trim, 0, 0.12, -hz * 0.36));
  group.add(box(hx * 1.76, 0.16, 0.56, paint.roof, 0, 0.14, hz * 0.4));
  group.add(box(hx * 1.76, 0.5, 0.1, paint.roof, 0, 0.42, hz * 0.68));
  for (const side of [-1, 1]) {
    group.add(box(0.05, 0.3, hz * 1.2, paint.body, side * hx * 0.94, 0.12, hz * 0.18));
    for (const z of [-hz * 0.62, hz * 0.74])
      group.add(box(0.05, 1.12, 0.05, paint.trim, side * hx * 0.9, 0.64, z));
    group.add(box(0.12, 0.08, 0.04, paint.taillight, side * hx * 0.7, 0.02, hz * 0.99));
  }
  group.add(box(hx * 2.08, 0.07, hz * 1.7, paint.roof, 0, 1.22, 0.06));
  for (const z of [-hz * 0.79, hz * 0.91])
    group.add(box(hx * 2.1, 0.1, 0.04, paint.accent, 0, 1.15, z));
}

/** A seated rider: helmet, jacket, arms forward to the bars, legs down. */
function addRider(
  group: THREE.Group,
  seat: { readonly y: number; readonly z: number },
  colours: { readonly jacket: number; readonly helmet: number },
  trousers: THREE.MeshStandardMaterial,
): void {
  const jacket = new THREE.MeshStandardMaterial({ color: colours.jacket, roughness: 0.85 });

  const helmet = new THREE.MeshStandardMaterial({ color: colours.helmet, roughness: 0.35 });
  group.add(box(0.36, 0.5, 0.24, jacket, 0, seat.y + 0.32, seat.z + 0.02, -0.18));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), helmet);
  head.position.set(0, seat.y + 0.7, seat.z - 0.06);
  group.add(head);
  group.add(box(0.238, 0.076, 0.085, trousers, 0, seat.y + 0.7, seat.z - 0.164));
  for (const side of [-1, 1]) {
    group.add(box(0.09, 0.09, 0.46, jacket, side * 0.2, seat.y + 0.405, seat.z - 0.24, -0.37));
    group.add(box(0.13, 0.13, 0.4, trousers, side * 0.12, seat.y + 0.04, seat.z - 0.18));
    group.add(box(0.11, 0.36, 0.12, trousers, side * 0.13, seat.y - 0.18, seat.z - 0.36));
  }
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
  const width =
    spec.type === "motorbike"
      ? 0.14
      : spec.type === "tuktuk"
        ? 0.16
        : spec.type === "bus"
          ? 0.3
          : detailed
            ? 0.205
            : 0.24;
  const outer = Math.sign(wheel.x) || 1;
  const enclosed = spec.type !== "motorbike" && spec.type !== "tuktuk";
  if (enclosed) {
    // One hollow casing instead of a solid cylinder covering the rotor.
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
  } else {
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheel.radius, wheel.radius, width, 18),
      paint.tire,
    );
    tire.rotation.z = Math.PI / 2;
    spin.add(tire);
    const sidewall = new THREE.Mesh(
      new THREE.TorusGeometry(wheel.radius * 0.86, wheel.radius * 0.16, 5, 16),
      paint.tire,
    );
    sidewall.rotation.y = Math.PI / 2;
    sidewall.scale.z = width / (wheel.radius * 0.3);
    spin.add(sidewall);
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
  if (enclosed) {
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
  const hubCap = new THREE.Mesh(
    enclosed
      ? new THREE.CircleGeometry(wheel.radius * 0.18, 16)
      : new THREE.CylinderGeometry(wheel.radius * 0.18, wheel.radius * 0.18, 0.032, 16),
    paint.hub,
  );
  if (enclosed) hubCap.rotation.y = (outer * Math.PI) / 2;
  else hubCap.rotation.z = Math.PI / 2;
  hubCap.position.x = faceX + outer * (enclosed ? 0.004 : -0.012);
  spin.add(hubCap);
  if (spec.type !== "motorbike" && spec.type !== "tuktuk")
    // The sculpted shell wraps its arches around the tyre, so tuck it inside.
    spin.position.x =
      outer * (detailed || (spec.type !== "van" && spec.type !== "bus") ? -0.022 : 0.02);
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
  let body: SculptedBody | undefined;
  let beacon: VehicleVisual["setBeacon"];
  const shell = new THREE.Group();
  if (type === "motorbike" || type === "tuktuk") {
    if (type === "motorbike") addMotorbikeBody(shell, spec, paint, options);
    else addTuktukBody(shell, spec, paint);
    const { y: hy, z: hz } = spec.halfExtents;
    if (options.rider)
      addRider(
        shell,
        type === "motorbike" ? { y: hy * 1.24, z: hz * 0.2 } : { y: 0.2, z: -hz * 0.36 },
        options.rider,
        paint.trim,
      );
    if (options.cargo && type === "motorbike") {
      shell.add(box(0.46, 0.4, 0.44, paint.accent, 0, hy * 1.24 + 0.24, hz * 0.66));
      shell.add(box(0.48, 0.04, 0.46, paint.trim, 0, hy * 1.24 + 0.45, hz * 0.66));
    }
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
    const visual = makeWheel(wheel, spec, paint, detailed);
    group.add(visual.pivot);
    return visual;
  });
  const damage = createDamageVisual(
    group,
    body?.group ?? shell,
    spec.halfExtents.x,
    spec.halfExtents.z,
  );
  // Vehicles move through the world, so temporal AA needs their own motion.
  group.traverse((child) => child.layers.enable(VEHICLE_MOTION_LAYER));
  return {
    group,
    wheels,
    sedan,
    updateDamage: damage.update,
    setBeacon: beacon,
    setDriverVisible(visible: boolean) {
      if (body?.cabin) body.cabin.visible = visible;
      if (
        visible &&
        !options.rider &&
        !playerRider &&
        (type === "motorbike" || type === "tuktuk")
      ) {
        const { y: hy, z: hz } = spec.halfExtents;
        playerRider = new THREE.Group();
        playerRider.name = "vehicle:rider";
        addRider(
          playerRider,
          type === "motorbike" ? { y: hy * 1.24, z: hz * 0.2 } : { y: 0.2, z: -hz * 0.36 },
          { jacket: 0x64705c, helmet: 0xf0e3c9 },
          paint.trim,
        );
        mergeByMaterial(playerRider);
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
    const stripe = box(0.025, 0.15, 1.48, paint.accent, side * spec.halfExtents.x, 0.02, 0.08);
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
