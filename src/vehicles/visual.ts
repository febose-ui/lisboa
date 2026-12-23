import * as THREE from "three";
import type { Vec3, VehicleType } from "../contracts";
import { buildSculptedBody, mergeByMaterial, type BodyStyle, type SculptedBody } from "./body";
import { FINISH_ROLE, vehicleModel, type VehicleModel, type VehicleParts } from "./models";
import { vehicleSpec, type VehicleSpec, type VehicleWheelSpec } from "./specs";
import type { VehicleDent, VehiclePose } from "./vehicle";

/**
 * Original low-poly vehicle art. The hatchback is the Round 1 car; the other
 * five types share the rig and a simple body so a later art pass can replace
 * one builder without touching physics. No external or copied assets.
 */

export interface VehicleVisualWheel {
  readonly pivot: THREE.Group;
  readonly spin: THREE.Group;
  readonly radius: number;
}

export interface VehicleVisual {
  readonly group: THREE.Group;
  readonly wheels: readonly VehicleVisualWheel[];
  /** Lamp glow: 0 off, 1 dipped beam. Brake lamps brighten with `braking`. */
  setLights(headlights: number, braking?: boolean): void;
  /** Shows or hides the figure at the wheel, where the model has one. */
  setDriver(present: boolean): void;
  /**
   * Pushes the body panels in at each dent and chars the paint of a wreck.
   * Cheap to call every frame: it only rebuilds when the dents change.
   */
  setDamage(dents: readonly VehicleDent[], integrity: number): void;
  dispose(): void;
}

const WRECK_COLOR = new THREE.Color(0x2b2725);
/** Horizontal reach of a dent, metres. */
const DENT_RADIUS = 1.05;

/** Everything that changes the deformed shape, so a cached dent only rebuilds when needed. */
function dentsSignature(dents: readonly VehicleDent[]): string {
  let key = "";
  for (const dent of dents)
    key += `${dent.x},${dent.y},${dent.z},${dent.nx},${dent.nz},${dent.depth};`;
  return key;
}

/**
 * Deforms every body mesh (not the wheels) of `root` from its original
 * vertex positions. Mesh vertices are taken into the root's local frame,
 * which is the chassis frame used by `VehicleDent`.
 */
function deformBody(
  root: THREE.Object3D,
  skip: ReadonlySet<THREE.Object3D>,
  dents: readonly VehicleDent[],
) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const v = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const visit = (object: THREE.Object3D) => {
    if (skip.has(object)) return;
    if (object instanceof THREE.Mesh) {
      const position = object.geometry.getAttribute("position") as
        THREE.BufferAttribute | undefined;
      if (position) {
        const original =
          (object.userData.restPositions as Float32Array | undefined) ??
          (object.userData.restPositions = Float32Array.from(position.array as ArrayLike<number>));
        matrix.multiplyMatrices(toRoot, object.matrixWorld);
        inverse.copy(matrix).invert();
        for (let i = 0; i < position.count; i++) {
          v.set(original[i * 3]!, original[i * 3 + 1]!, original[i * 3 + 2]!).applyMatrix4(matrix);
          for (const dent of dents) {
            const d = Math.hypot(v.x - dent.x, v.z - dent.z);
            if (d >= DENT_RADIUS) continue;
            const fall = (1 - d / DENT_RADIUS) ** 2;
            // Roof and sills crumple less than the panels at bumper height.
            const height = 1 - Math.min(0.6, Math.abs(v.y - dent.y) * 0.5);
            const push = dent.depth * fall * height;
            v.x += dent.nx * push;
            v.z += dent.nz * push;
            v.y -= push * 0.25;
          }
          v.applyMatrix4(inverse);
          position.setXYZ(i, v.x, v.y, v.z);
        }
        position.needsUpdate = true;
        object.geometry.computeVertexNormals();
        object.geometry.computeBoundingSphere();
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(root);
}

/**
 * A dented copy of a sculpted body part. The sculpts are shared by every car
 * of a type and carry authored normals, so the normals are bent along with the
 * panel instead of being recomputed.
 */
function dentGeometry(
  source: THREE.BufferGeometry,
  dents: readonly VehicleDent[],
): THREE.BufferGeometry {
  const geometry = source.clone();
  const from = source.getAttribute("position");
  const facing = source.getAttribute("normal");
  const position = new Float32Array(from.count * 3);
  const normal = new Float32Array(from.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < from.count; i++) {
    p.fromBufferAttribute(from, i);
    n.fromBufferAttribute(facing, i);
    const { x, y, z } = p;
    for (const dent of dents) {
      const dx = x - dent.x;
      const dz = z - dent.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= DENT_RADIUS) continue;
      const near = 1 - distance / DENT_RADIUS;
      // Roof and sills crumple less than the panels at bumper height.
      const depth = dent.depth * (1 - Math.min(0.6, Math.abs(y - dent.y) * 0.5));
      const push = depth * near * near;
      p.x += dent.nx * push;
      p.z += dent.nz * push;
      p.y -= push * 0.25;
      if (distance < 1e-4) continue;
      const slope = (-2 * depth * near) / (DENT_RADIUS * distance);
      const along = dent.nx * n.x + dent.nz * n.z;
      n.x -= slope * dx * along;
      n.z -= slope * dz * along;
    }
    n.normalize();
    p.toArray(position, i * 3);
    n.toArray(normal, i * 3);
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Optional shared reflection environment for paint and glass, normally a
 * PMREM of the sky. Set it once the renderer exists; later visuals pick it
 * up and `setVehicleReflections` scales it with daylight.
 */
let reflectionEnvironment: THREE.Texture | null = null;
let reflectionIntensity = 1;
const reflectiveMaterials = new Set<THREE.MeshStandardMaterial>();

export function setVehicleEnvironment(texture: THREE.Texture | null): void {
  reflectionEnvironment = texture;
  for (const material of reflectiveMaterials) {
    material.envMap = texture;
    material.needsUpdate = true;
  }
}

export function setVehicleReflections(intensity: number): void {
  reflectionIntensity = intensity;
  for (const material of reflectiveMaterials) {
    material.envMapIntensity = intensity * ((material.userData.envScale as number) ?? 1);
  }
}

function reflective<T extends THREE.MeshStandardMaterial>(material: T, scale = 1): T {
  material.userData.envScale = scale;
  material.envMap = reflectionEnvironment;
  material.envMapIntensity = reflectionIntensity * scale;
  reflectiveMaterials.add(material);
  return material;
}

export interface VehicleVisualOptions {
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly paintColor?: number;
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
  readonly headlight: THREE.MeshStandardMaterial;
  readonly taillight: THREE.MeshStandardMaterial;
}

function makePaint(spec: VehicleSpec, paintColor?: number): Paint {
  return {
    chrome: reflective(
      new THREE.MeshStandardMaterial({ color: 0xc9cdd0, roughness: 0.18, metalness: 1 }),
      0.9,
    ),
    body: reflective(
      new THREE.MeshPhysicalMaterial({
        color: paintColor ?? spec.bodyColor,
        roughness: 0.27,
        metalness: 0.35,
        clearcoat: 1,
        clearcoatRoughness: 0.07,
      }),
    ),
    roof: reflective(
      new THREE.MeshPhysicalMaterial({
        color: spec.roofColor,
        roughness: 0.27,
        metalness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
    ),
    trim: new THREE.MeshStandardMaterial({ color: spec.trimColor, roughness: 0.72 }),
    glass: reflective(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(spec.glassColor).lerp(new THREE.Color(0x7798ac), 0.46),
        roughness: 0.06,
        metalness: 0.69,
      }),
      1.55,
    ),
    accent: new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.6 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 0.95 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x8d9294, roughness: 0.45, metalness: 0.6 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf4e8c2,
      emissive: 0xfff1cf,
      emissiveIntensity: 0.05,
      roughness: 0.3,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x8e2a24,
      emissive: 0xff0600,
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
  // A step-through city scooter: low floorboard, a front leg shield with
  // the headlamp, a rounded rear cowl under the seat and a top box.
  const { y: hy, z: hz } = spec.halfExtents;
  group.add(box(0.3, 0.08, 0.72, paint.trim, 0, -hy * 0.35, -hz * 0.05)); // floorboard
  group.add(box(0.42, 0.62, 0.08, paint.body, 0, hy * 0.25, -hz * 0.5, -0.22)); // leg shield
  group.add(box(0.14, 0.5, 0.14, paint.body, 0, hy * 0.55, -hz * 0.62, -0.3)); // steering column
  group.add(box(0.66, 0.05, 0.06, paint.chrome, 0, hy * 1.32, -hz * 0.7)); // handlebar
  group.add(box(0.2, 0.12, 0.1, paint.body, 0, hy * 1.32, -hz * 0.66)); // headset
  group.add(box(0.16, 0.12, 0.05, paint.headlight, 0, hy * 1.32, -hz * 0.73));
  group.add(box(0.4, 0.34, 0.62, paint.body, 0, hy * 0.2, hz * 0.4)); // rear cowl
  group.add(box(0.32, 0.1, 0.58, paint.trim, 0, hy * 0.73, hz * 0.32)); // seat
  group.add(box(0.36, 0.26, 0.3, paint.roof, 0, hy * 1.0, hz * 0.82)); // top box
  group.add(box(0.12, 0.05, 0.04, paint.taillight, 0, hy * 0.36, hz * 0.72));
  group.add(box(0.3, 0.06, 0.4, paint.body, 0, -hy * 0.02, -hz * 0.66)); // front mudguard
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

function makeWheel(wheel: VehicleWheelSpec, spec: VehicleSpec, paint: Paint): VehicleVisualWheel {
  const pivot = new THREE.Group();
  pivot.position.set(wheel.x, wheel.y - spec.suspension.restLength, wheel.z);
  const spin = new THREE.Group();
  pivot.add(spin);
  const width = spec.type === "motorbike" ? 0.14 : spec.type === "bus" ? 0.3 : 0.22;
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(wheel.radius, wheel.radius, width, 24),
    paint.tire,
  );
  tire.rotation.z = Math.PI / 2;
  spin.add(tire);
  const sidewall = new THREE.Mesh(
    new THREE.TorusGeometry(wheel.radius * 0.86, wheel.radius * 0.16, 6, 24),
    paint.tire,
  );
  sidewall.rotation.y = Math.PI / 2;
  sidewall.scale.z = width / (wheel.radius * 0.3);
  spin.add(sidewall);
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(wheel.radius * 0.62, wheel.radius * 0.62, width * 1.02, 20),
    paint.hub,
  );
  rim.rotation.z = Math.PI / 2;
  spin.add(rim);
  const outer = Math.sign(wheel.x) || 1;
  for (let spoke = 0; spoke < 5; spoke++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, wheel.radius * 1.12, 0.05),
      paint.chrome,
    );
    bar.position.x = outer * width * 0.52;
    bar.rotation.x = (spoke / 5) * Math.PI;
    spin.add(bar);
  }
  mergeByMaterial(spin);
  return { pivot, spin, radius: wheel.radius };
}

/** Panes look the same on every car, so all share one material. */
let sharedGlass: THREE.MeshStandardMaterial | undefined;

function glassMaterial(): THREE.MeshStandardMaterial {
  sharedGlass ??= reflective(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.05,
      metalness: 0.35,
      transparent: true,
      opacity: 0.7,
    }),
    1.7,
  );
  return sharedGlass;
}

interface Livery {
  readonly paint: THREE.IUniform<THREE.Color>;
  readonly roof: THREE.IUniform<THREE.Color>;
  /** Brightness of the head lamps and the tail lamps. */
  readonly lamps: THREE.IUniform<THREE.Vector2>;
}

/**
 * Paint, rubber, chrome and lamps in one material and so in one draw. The
 * `finish` attribute carries roughness, metalness, shine and a role per vertex.
 */
function solidMaterial(livery: Livery): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
  });
  material.name = "vehicle:solid";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      liveryPaint: livery.paint,
      liveryRoof: livery.roof,
      liveryLamps: livery.lamps,
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 finish;\nvarying vec4 vFinish;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = finish;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vFinish;
        uniform vec3 liveryPaint;
        uniform vec3 liveryRoof;
        uniform vec2 liveryLamps;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        int role = int(vFinish.w * 255. + .5);
        if (role == ${FINISH_ROLE.paint}) diffuseColor.rgb *= liveryPaint;
        if (role == ${FINISH_ROLE.roof}) diffuseColor.rgb *= liveryRoof;`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;")
      .replace(
        "#include <emissivemap_fragment>",
        `// The lens tints dim the rim and the ribs, so a lit lamp keeps its shape.
        if (role == ${FINISH_ROLE.headlight})
          totalEmissiveRadiance = vec3(1., .88, .62) * vColor.rgb * liveryLamps.x;
        if (role == ${FINISH_ROLE.taillight})
          totalEmissiveRadiance = vec3(1.9, .02, .0) * vColor.r * liveryLamps.y;`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        if (role != ${FINISH_ROLE.paint} && role != ${FINISH_ROLE.roof} && role != ${FINISH_ROLE.lacquer})
          material.clearcoat = 0.;`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `iblIrradiance *= vFinish.z;
        radiance *= vFinish.z;
        clearcoatRadiance *= vFinish.z;
        #include <lights_fragment_end>`,
      );
  };
  return reflective(material);
}

/** Metres from the camera at which a vehicle drops to its next version. */
export function vehicleDetailDistances(spec: VehicleSpec): { mid: number; far: number } {
  const length = spec.halfExtents.z * 2;
  return { mid: 20 + 3 * length, far: 48 + 7 * length };
}

/** Assembles a sculpted car. Geometry is shared; only the livery is its own. */
function createModelVisual(
  spec: VehicleSpec,
  model: VehicleModel,
  options: VehicleVisualOptions,
): VehicleVisual {
  const group = new THREE.Group();
  group.name = `vehicle-${spec.type}`;
  const livery: Livery = {
    // The sculpts share one placeholder paint, so the livery comes from the spec.
    paint: { value: new THREE.Color(options.paintColor ?? spec.bodyColor) },
    roof: { value: new THREE.Color(spec.roofColor) },
    lamps: { value: new THREE.Vector2(0.05, 0.08) },
  };
  const solid = solidMaterial(livery);
  const distances = vehicleDetailDistances(spec);
  const version = (parts: VehicleParts | undefined): THREE.Object3D => {
    const holder = new THREE.Group();
    for (const [slot, geometry] of parts ?? []) {
      const mesh = new THREE.Mesh(geometry, slot === "glass" ? glassMaterial() : solid);
      mesh.name = `${spec.type}:${slot}`;
      mesh.castShadow = (options.castShadow ?? false) && slot !== "glass";
      mesh.receiveShadow = options.receiveShadow ?? false;
      holder.add(mesh);
    }
    return holder;
  };
  /** three.js picks the version by distance as it draws. */
  const detailed = (
    near: VehicleParts | undefined,
    mid: VehicleParts | undefined,
    far: VehicleParts | undefined,
  ): THREE.LOD => {
    const lod = new THREE.LOD();
    lod.addLevel(version(near), 0);
    if (model.bodyMid) lod.addLevel(version(mid), distances.mid, 0.06);
    if (model.bodyFar) lod.addLevel(version(far), distances.far, 0.06);
    return lod;
  };
  const body = detailed(model.body, model.bodyMid, model.bodyFar);
  group.add(body);
  const panels: { readonly mesh: THREE.Mesh; readonly intact: THREE.BufferGeometry }[] = [];
  body.traverse((part) => {
    if (part instanceof THREE.Mesh) panels.push({ mesh: part, intact: part.geometry });
  });
  /** The dents already pressed in; `reset` and `repair` hand over a new list. */
  let pressed = "";
  let wrecked = false;
  const straighten = () => {
    for (const { mesh, intact } of panels) {
      if (mesh.geometry !== intact) mesh.geometry.dispose();
      mesh.geometry = intact;
    }
  };
  const driver = detailed(model.driver, model.driverMid, model.driverFar);
  group.add(driver);
  const wheels = spec.wheels.map((wheel): VehicleVisualWheel => {
    const pivot = new THREE.Group();
    pivot.position.set(wheel.x, wheel.y - spec.suspension.restLength, wheel.z);
    const spin = new THREE.Group();
    pivot.add(spin);
    // The far body has its wheels fused in.
    const hub = detailed(model.wheel, model.wheelMid ?? model.wheel, undefined);
    // The rim faces +X; turn it round for the other side instead of mirroring.
    if (wheel.x < 0) hub.rotation.y = Math.PI;
    spin.add(hub);
    group.add(pivot);
    return { pivot, spin, radius: wheel.radius };
  });
  return {
    group,
    wheels,
    setLights(headlights: number, braking = false) {
      livery.lamps.value.set(0.05 + 2.9 * headlights, braking ? 1.5 : 0.08 + 0.36 * headlights);
    },
    setDriver(present) {
      driver.visible = present;
    },
    setDamage(dents, integrity) {
      const key = dentsSignature(dents);
      if (key !== pressed) {
        pressed = key;
        straighten();
        if (dents.length)
          for (const { mesh, intact } of panels) mesh.geometry = dentGeometry(intact, dents);
      }
      if (integrity <= 0 === wrecked) return;
      wrecked = integrity <= 0;
      livery.paint.value.set(options.paintColor ?? spec.bodyColor);
      livery.roof.value.set(spec.roofColor);
      if (wrecked) {
        livery.paint.value.lerp(WRECK_COLOR, 0.8);
        livery.roof.value.lerp(WRECK_COLOR, 0.8);
      }
    },
    dispose() {
      straighten();
      reflectiveMaterials.delete(solid);
      solid.dispose();
    },
  };
}

export function createVehicleVisual(
  type: VehicleType,
  options: VehicleVisualOptions = {},
): VehicleVisual {
  const spec = vehicleSpec(type);
  const model = vehicleModel(type);
  if (model) return createModelVisual(spec, model, options);
  const group = new THREE.Group();
  group.name = `vehicle-${type}`;
  const paint = makePaint(spec, options.paintColor);
  // The raked glass reflects a brighter band of sky along its top edge.
  paint.glass.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 pane;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      pane=position;`,
      );
    shader.fragmentShader =
      "varying vec3 pane;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      float tint=smoothstep(.22,.91,pane.y);
      outgoingLight*=.35+.85*tint;
      outgoingLight+=vec3(.18,.22,.24)*(.4+tint)*smoothstep(.66,.7,pane.y+pane.x*.17)*min(1.,length(outgoingLight));
      #include <opaque_fragment>`,
      );
  };
  let body: SculptedBody | undefined;
  if (type === "motorbike") {
    addMotorbikeBody(group, spec, paint, options);
  } else {
    const style: BodyStyle =
      type === "van"
        ? "van"
        : type === "bus"
          ? "bus"
          : type === "hatchback"
            ? "hatchback"
            : "sedan";
    body = buildSculptedBody(spec, style, paint);
    group.add(body.group);
    if (type === "taxi") addTaxiSign(body, paint);
    if (type === "police") addPoliceBar(body, paint);
    if (type === "taxi" || type === "police") mergeByMaterial(body.group);
    body.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = options.castShadow ?? false;
        object.receiveShadow = options.receiveShadow ?? false;
      }
    });
  }
  const wheels = spec.wheels.map((wheel) => {
    const visual = makeWheel(wheel, spec, paint);
    visual.pivot.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = options.castShadow ?? false;
      object.receiveShadow = options.receiveShadow ?? false;
    });
    group.add(visual.pivot);
    return visual;
  });
  const wheelPivots = new Set<THREE.Object3D>(wheels.map((wheel) => wheel.pivot));
  let dentKey = "";
  let wrecked = false;
  const paintColors = {
    body: paint.body.color.clone(),
    roof: paint.roof.color.clone(),
    glass: paint.glass.color.clone(),
  };
  return {
    group,
    wheels,
    setLights(headlights: number, braking = false) {
      paint.headlight.emissiveIntensity = 0.05 + 2.6 * headlights;
      paint.taillight.emissiveIntensity = braking ? 1.5 : 0.2 + 0.5 * headlights;
    },
    setDriver() {},
    setDamage(dents, integrity) {
      const key = dentsSignature(dents);
      if (key !== dentKey) {
        dentKey = key;
        // Deform in the chassis frame: momentarily drop the world pose.
        const position = group.position.clone();
        const quaternion = group.quaternion.clone();
        group.position.set(0, 0, 0);
        group.quaternion.identity();
        deformBody(group, wheelPivots, dents);
        group.position.copy(position);
        group.quaternion.copy(quaternion);
      }
      const isWreck = integrity <= 0;
      if (isWreck !== wrecked) {
        wrecked = isWreck;
        paint.body.color.copy(paintColors.body).lerp(WRECK_COLOR, isWreck ? 0.8 : 0);
        paint.roof.color.copy(paintColors.roof).lerp(WRECK_COLOR, isWreck ? 0.8 : 0);
        if (isWreck) paint.glass.color.setHex(0x111111);
        else paint.glass.color.copy(paintColors.glass);
      }
    },
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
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

function addPoliceBar(body: SculptedBody, paint: Paint): void {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.26), paint.trim);
  bar.position.set(0, body.roofY + 0.07, 0.05);
  body.group.add(bar);
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.11, 0.22),
      side < 0 ? paint.accent : paint.headlight,
    );
    lamp.position.set(side * 0.3, body.roofY + 0.12, 0.05);
    body.group.add(lamp);
  }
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
