import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Scene,
} from "three";
import art from "../art/weapons.json";
import gunfire from "../art/gunfire.json";
import { artGeometry } from "../art/mesh";
import { markMoving } from "../rendering/motion-vectors";
import type { PlayerRigParts } from "../player/rig";
import { holdWeapon, type HoldPose } from "./hold";
import { WEAPON_IDS, type WeaponId } from "./state";

const MUZZLE: Readonly<Record<WeaponId, Vector3>> = {
  brisa: new Vector3(0, 0.054, -0.18),
  nortada: new Vector3(0, 0.05, -0.48),
};

interface Particle {
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly direction: Vector3;
  readonly size: Vector3;
  readonly colour: Color;
  life: number;
  span: number;
  gravity: number;
}

/** Chips stay in the masonry until this many newer ones, or this far away. */
const MAX_CHIPS = 48;
const CHIP_REACH_M = 140;
const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, -1);
const matrix = new Matrix4();
const turn = new Quaternion();
const scale = new Vector3();
const tint = new Color();

/** One instanced draw for a kind of particle, drawn only while some are alive. */
function createPool(scene: Scene, mesh: InstancedMesh, grow: number) {
  const live: Particle[] = [];
  const capacity = mesh.instanceMatrix.count;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.setColorAt(0, tint.set(0xffffff));
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  scene.add(mesh);
  return {
    add(particle: Particle) {
      if (live.length === capacity) live.shift();
      live.push(particle);
    },
    update(delta: number) {
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i]!;
        p.life -= delta;
        if (p.life <= 0) {
          live.splice(i, 1);
          continue;
        }
        p.velocity.y -= p.gravity * delta;
        p.position.addScaledVector(p.velocity, delta);
      }
      mesh.visible = live.length > 0;
      if (!mesh.visible && !mesh.count) return;
      mesh.count = live.length;
      for (const [i, p] of live.entries()) {
        const left = p.life / p.span;
        turn.setFromUnitVectors(FORWARD, p.direction);
        scale.copy(p.size).multiplyScalar(1 + (1 - left) * grow);
        mesh.setMatrixAt(i, matrix.compose(p.position, turn, scale));
        mesh.setColorAt(i, tint.copy(p.colour).multiplyScalar(left));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
    get count() {
      return live.length;
    },
  };
}

/** The weapon in the player's hands plus its tracers, sparks and dust. */
export function createWeaponView(scene: Scene, random: () => number = Math.random) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.3,
  });
  const group = new Group();
  group.name = "player-weapon";
  const models = Object.fromEntries(
    WEAPON_IDS.map((id) => {
      const mesh = new Mesh(artGeometry(art, id), material);
      mesh.name = `weapon:${id}`;
      mesh.castShadow = true;
      group.add(mesh);
      return [id, mesh];
    }),
  ) as unknown as Record<WeaponId, Mesh>;
  markMoving(group);
  group.visible = false;

  const streaks = createPool(
    scene,
    new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ blending: AdditiveBlending, transparent: true, depthWrite: false }),
      64,
    ),
    0,
  );
  const puffs = createPool(
    scene,
    new InstancedMesh(
      new SphereGeometry(1, 7, 5),
      new MeshBasicMaterial({ transparent: true, opacity: 0.34, depthWrite: false }),
      12,
    ),
    1.8,
  );
  const chips = new InstancedMesh(
    artGeometry(gunfire, "stone"),
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    MAX_CHIPS,
  );
  chips.name = "bullet-chips";
  chips.count = 0;
  chips.visible = false;
  chips.receiveShadow = true;
  chips.frustumCulled = false;
  scene.add(chips);
  let nextChip = 0;
  const lastChip = new Vector3();
  const jitter = (reach: number) => (random() * 2 - 1) * reach;
  const muzzle = new Vector3();

  return {
    group,
    pose(parts: PlayerRigParts, id: WeaponId, hold: HoldPose) {
      group.visible = hold.drawn > 0.25;
      if (hold.drawn <= 0) return;
      if (group.parent !== parts.torso) parts.torso.add(group);
      for (const other of WEAPON_IDS) models[other].visible = other === id;
      holdWeapon(parts, id, hold, group.position, group.quaternion);
    },
    hide() {
      group.visible = false;
      group.removeFromParent();
    },
    muzzle(id: WeaponId) {
      group.updateWorldMatrix(true, false);
      return muzzle.copy(MUZZLE[id]).applyMatrix4(group.matrixWorld).clone();
    },
    tracer(from: Vector3, to: Vector3, colour: number) {
      const direction = to.clone().sub(from);
      const length = direction.length();
      if (length < 0.3) return;
      direction.divideScalar(length);
      streaks.add({
        position: from.clone().addScaledVector(direction, length / 2),
        velocity: new Vector3(),
        direction,
        size: new Vector3(0.014, 0.014, length),
        colour: new Color(colour).multiplyScalar(2.2),
        life: 0.09,
        span: 0.09,
        gravity: 0,
      });
    },
    flash(from: Vector3, along: Vector3, colour: number) {
      for (let i = 0; i < 6; i++) {
        const direction = along
          .clone()
          .add(new Vector3(jitter(0.6), jitter(0.6), jitter(0.6)))
          .normalize();
        const length = i ? 0.09 + random() * 0.1 : 0.26;
        streaks.add({
          position: from.clone().addScaledVector(direction, length / 2),
          velocity: new Vector3(),
          direction,
          size: new Vector3(i ? 0.018 : 0.05, i ? 0.018 : 0.05, length),
          colour: new Color(colour).multiplyScalar(5),
          life: 0.055,
          span: 0.055,
          gravity: 0,
        });
      }
    },
    /** A scab knocked out of a wall or the paving. */
    chip(at: Vector3, normal: Vector3) {
      if (chips.count && at.distanceTo(lastChip) > CHIP_REACH_M) chips.count = nextChip = 0;
      lastChip.copy(at);
      turn.setFromUnitVectors(UP, normal);
      turn.multiply(new Quaternion().setFromAxisAngle(UP, random() * Math.PI * 2));
      scale.setScalar(0.8 + random() * 0.7);
      chips.setMatrixAt(nextChip, matrix.compose(at, turn, scale));
      chips.instanceMatrix.needsUpdate = true;
      nextChip = (nextChip + 1) % MAX_CHIPS;
      chips.count = Math.min(MAX_CHIPS, chips.count + 1);
      chips.visible = true;
    },
    /** Glass or lens fragments falling out of a frame. */
    shards(at: Vector3, normal: Vector3, count: number, spread: number) {
      for (let i = 0; i < count; i++) {
        const velocity = normal
          .clone()
          .multiplyScalar(0.4 + random() * 1.5)
          .add(new Vector3(jitter(1.1), random() * 1.1, jitter(1.1)));
        const life = 0.35 + random() * 0.35;
        streaks.add({
          position: at
            .clone()
            .add(new Vector3(jitter(spread), jitter(spread * 0.6), jitter(spread))),
          velocity,
          direction: new Vector3(jitter(1), jitter(1), jitter(1) + 0.01).normalize(),
          size: new Vector3(0.012 + random() * 0.016, 0.004, 0.012 + random() * 0.022),
          colour: new Color(0xbfe3dc).multiplyScalar(0.55),
          life,
          span: life,
          gravity: 9.8,
        });
      }
    },
    /** Air and rubber dust leaving a tyre. */
    blast(at: Vector3, normal: Vector3) {
      for (let i = 0; i < 4; i++)
        puffs.add({
          position: at.clone().addScaledVector(normal, 0.05),
          velocity: normal
            .clone()
            .multiplyScalar(0.8 + random())
            .add(new Vector3(jitter(0.5), random() * 0.4, jitter(0.5))),
          direction: normal.clone(),
          size: new Vector3(0.08, 0.08, 0.08),
          colour: new Color(0x8f8b84),
          life: 0.6,
          span: 0.6,
          gravity: 0,
        });
    },
    /** `dusty` surfaces throw powder as well as sparks. */
    impact(at: Vector3, normal: Vector3, dusty = true) {
      for (let i = 0; i < 6; i++) {
        const velocity = normal
          .clone()
          .multiplyScalar(1.4 + random() * 2)
          .add(new Vector3(jitter(1.9), 0.4 + random() * 1.4, jitter(1.9)));
        const life = 0.2 + random() * 0.2;
        streaks.add({
          position: at.clone().addScaledVector(normal, 0.03),
          velocity,
          direction: velocity.clone().normalize(),
          size: new Vector3(0.014, 0.014, 0.075),
          colour: new Color(0xffb45c).multiplyScalar(3),
          life,
          span: life,
          gravity: 9.8,
        });
      }
      if (!dusty) return;
      puffs.add({
        position: at.clone().addScaledVector(normal, 0.06),
        velocity: normal
          .clone()
          .multiplyScalar(0.5)
          .add(new Vector3(0, 0.35, 0)),
        direction: normal.clone(),
        size: new Vector3(0.075, 0.075, 0.075),
        colour: new Color(0xcdbb9c),
        life: 0.5,
        span: 0.5,
        gravity: 0,
      });
    },
    update(delta: number) {
      streaks.update(delta);
      puffs.update(delta);
    },
    get live() {
      return streaks.count + puffs.count;
    },
  };
}
