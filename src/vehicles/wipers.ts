import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  type Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Vector3,
} from "three";
import type { VehicleSpec } from "./specs";

/** One batch of moving arms and blades for the near fleet. Sweep is measured
 * along the glass plane rather than in the world vertical. */
export function createWipers() {
  const capacity = 96;
  const object = new InstancedMesh(
    new BoxGeometry(),
    new MeshStandardMaterial({ roughness: 0.34, metalness: 0.24 }),
    capacity,
  );
  object.name = "Rain wipers";
  object.visible = false;
  object.count = 0;
  object.frustumCulled = false;
  object.instanceMatrix.setUsage(DynamicDrawUsage);
  const pivot = new Matrix4(),
    sweep = new Matrix4(),
    transform = new Matrix4();
  const scale = new Vector3();
  const steel = new Color(0x697478),
    blade = new Color(0x13181e);
  object.setColorAt(0, steel);
  // Advance phase with elapsed simulation time, preserving angle while the rain rate changes.
  let phase = 0,
    lastTime = 0;
  function fit(group: Group, spec: VehicleSpec, phaseOffset = 0) {
    const {
      type,
      halfExtents: { x: hx, z: hz },
    } = spec;
    if (type === "motorbike" || type === "tuktuk" || object.count + 6 > capacity) return;
    const wheel = spec.wheels[0]!;
    const ground = wheel.y - spec.suspension.restLength - wheel.radius;
    const beat = 0.5 - 0.5 * Math.cos(phase + phaseOffset);
    group.updateMatrix();
    function arm(x: number, y: number, z: number, pitch: number, angle: number, length: number) {
      pivot
        .makeRotationX(pitch)
        .setPosition(x, ground + y, z)
        .premultiply(group.matrix);
      pivot.multiply(sweep.makeRotationZ(angle));
      for (let part = 0; part < 2; part++) {
        const start = part ? 0.31 : 0,
          end = part ? 1 : 0.68;
        const width = part ? 0.027 : 0.014;
        transform
          .makeTranslation(0, (start + end) * 0.5 * length, part ? 0 : 0.01)
          .scale(scale.set(width, length * (end - start), 0.015));
        object.setMatrixAt(object.count, transform.premultiply(pivot));
        object.setColorAt(object.count, part ? blade : steel);
        object.count++;
      }
    }
    for (const side of [-0.73, 0.07]) {
      const angle = -1.42 + 1.5 * beat;
      if (type === "bus") arm(side * hx, 1.22, -hz - 0.075, 0, angle, hx * 0.78);
      else if (type === "van")
        arm(
          side * hx,
          1.2,
          // The screen bows back towards the pillars.
          -hz + (side < -0.5 ? 0.7 : 0.585),
          Math.atan2(0.6, 0.78),
          angle,
          hx * 0.73,
        );
      else
        arm(
          side * hx,
          0.9,
          -hz * 0.42 - 0.019,
          Math.atan2(hz * 0.37, type === "hatchback" ? 0.56 : 0.53),
          angle,
          hx * 0.74,
        );
    }
    if (type === "hatchback" && !group.userData.sedan)
      arm(0, 0.94, hz * 0.9 + 0.016, Math.atan2(-hz * 0.2, 0.5), -1.28 + 2.56 * beat, 0.52);
  }
  return {
    object,
    fit,
    begin(time: number, rain: number) {
      phase = (phase + Math.max(0, time - lastTime) * (2.1 + 4.4 * rain)) % (2 * Math.PI);
      lastTime = time;
      object.count = 0;
      object.visible = false;
      return rain > 0.14;
    },
    end() {
      object.visible = object.count > 0;
      if (object.visible) {
        object.instanceMatrix.needsUpdate = true;
        if (object.instanceColor) object.instanceColor.needsUpdate = true;
      }
    },
  };
}
