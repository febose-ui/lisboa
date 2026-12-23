import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  type Scene,
} from "three";
import type { TerrainSampler, Vec3 } from "../contracts";
import { createFootPolice, type FootOfficerState, type FootPoliceState } from "../ai/police";
import type { PursuitState, PursuitTarget } from "../ai/traffic/pursuit";

export interface LisbonPoliceState {
  readonly officers: readonly FootOfficerState[];
  /** A patrol car or officer can see the target. */
  readonly sighted: boolean;
  /** 0 to 1; patrol cars hand over to on-foot officers once they deploy. */
  readonly arrest: number;
  readonly patrolArrest: number;
  readonly footArrest: number;
}

export interface LisbonPoliceOptions {
  readonly terrain?: Pick<TerrainSampler, "getHeightAt">;
  readonly clearLine?: (from: Vec3, to: Vec3) => boolean;
  readonly shadows?: boolean;
}

export interface LisbonPolice {
  readonly state: LisbonPoliceState;
  update(
    deltaSeconds: number,
    patrol: PursuitState,
    wantedUnits: number,
    target: PursuitTarget | undefined,
  ): LisbonPoliceState;
  dispose(): void;
}

interface OfficerVisual {
  readonly group: Group;
  readonly leftLeg: Group;
  readonly rightLeg: Group;
  readonly leftArm: Group;
  readonly rightArm: Group;
  readonly body: Group;
  phase: number;
  last: Vec3;
}

/** Stylized original foot officers: navy uniform, hi-vis band and peaked cap. */
function createOfficerParts() {
  const navy = new MeshLambertMaterial({ color: 0x1d2b45 });
  const dark = new MeshLambertMaterial({ color: 0x121826 });
  const skin = new MeshLambertMaterial({ color: 0xd9a47f });
  const band = new MeshLambertMaterial({ color: 0xf0d54a });
  const torsoGeometry = new BoxGeometry(0.44, 0.58, 0.26);
  const bandGeometry = new BoxGeometry(0.45, 0.14, 0.27);
  const headGeometry = new SphereGeometry(0.14, 8, 6);
  const capGeometry = new CylinderGeometry(0.16, 0.16, 0.08, 8);
  const peakGeometry = new BoxGeometry(0.24, 0.03, 0.12);
  const armGeometry = new BoxGeometry(0.12, 0.42, 0.14);
  const legGeometry = new BoxGeometry(0.16, 0.58, 0.18);
  const geometries = [
    torsoGeometry,
    bandGeometry,
    headGeometry,
    capGeometry,
    peakGeometry,
    armGeometry,
    legGeometry,
  ];
  const materials = [navy, dark, skin, band];
  const mesh = (
    geometry: BoxGeometry | SphereGeometry | CylinderGeometry,
    material: MeshLambertMaterial,
    x: number,
    y: number,
    z: number,
  ) => {
    const part = new Mesh(geometry, material);
    part.position.set(x, y, z);
    return part;
  };
  const limb = (
    geometry: BoxGeometry,
    material: MeshLambertMaterial,
    x: number,
    pivotY: number,
    offsetY: number,
  ) => {
    const pivot = new Group();
    pivot.position.set(x, pivotY, 0);
    pivot.add(mesh(geometry, material, 0, offsetY, 0));
    return pivot;
  };
  return {
    geometries,
    materials,
    build() {
      const group = new Group();
      group.name = "Police officer";
      const body = new Group();
      body.add(mesh(torsoGeometry, navy, 0, 1.12, 0));
      body.add(mesh(bandGeometry, band, 0, 1.22, 0));
      body.add(mesh(headGeometry, skin, 0, 1.56, 0));
      body.add(mesh(capGeometry, dark, 0, 1.7, 0));
      body.add(mesh(peakGeometry, dark, 0, 1.66, -0.13));
      const leftLeg = limb(legGeometry, dark, 0.12, 0.72, -0.29);
      const rightLeg = limb(legGeometry, dark, -0.12, 0.72, -0.29);
      const leftArm = limb(armGeometry, navy, 0.28, 1.36, -0.19);
      const rightArm = limb(armGeometry, navy, -0.28, 1.36, -0.19);
      group.add(body, leftLeg, rightLeg, leftArm, rightArm);
      return { group, body, leftLeg, rightLeg, leftArm, rightArm };
    },
  };
}

export function createLisbonPolice(scene: Scene, options: LisbonPoliceOptions = {}): LisbonPolice {
  const foot = createFootPolice({
    ...(options.clearLine ? { clearLine: options.clearLine } : {}),
    ...(options.terrain ? { groundAt: (x, z) => options.terrain!.getHeightAt(x, z) } : {}),
  });
  const parts = createOfficerParts();
  const visuals = new Map<string, OfficerVisual>();
  let patrol: PursuitState = { units: [], sighted: false, arrest: 0 };
  let state: LisbonPoliceState = {
    officers: [],
    sighted: false,
    arrest: 0,
    patrolArrest: 0,
    footArrest: 0,
  };

  function removeVisual(id: string) {
    const visual = visuals.get(id);
    if (!visual) return;
    scene.remove(visual.group);
    visuals.delete(id);
  }

  function sync(officers: readonly FootOfficerState[], dt: number) {
    const alive = new Set<string>();
    for (const officer of officers) {
      alive.add(officer.id);
      let visual = visuals.get(officer.id);
      if (!visual) {
        const built = parts.build();
        built.group.traverse((part) => {
          part.castShadow = options.shadows ?? false;
        });
        scene.add(built.group);
        visual = { ...built, phase: 0, last: { ...officer.position } };
        visuals.set(officer.id, visual);
      }
      const moved = Math.hypot(
        officer.position.x - visual.last.x,
        officer.position.z - visual.last.z,
      );
      visual.last = { ...officer.position };
      if (moved > 0.0005) visual.phase += moved * 4.2;
      visual.group.position.set(officer.position.x, officer.position.y, officer.position.z);
      visual.group.rotation.y = officer.heading;
      const moving = officer.activity === "chasing" && moved > 0.0005;
      const swing = moving ? Math.sin(visual.phase) * 0.55 : 0;
      const ease = moving ? 1 : Math.max(0, 1 - dt * 8);
      visual.leftLeg.rotation.x += (swing - visual.leftLeg.rotation.x) * ease;
      visual.rightLeg.rotation.x += (-swing - visual.rightLeg.rotation.x) * ease;
      visual.leftArm.rotation.x += (-swing * 0.7 - visual.leftArm.rotation.x) * ease;
      visual.rightArm.rotation.x += (swing * 0.7 - visual.rightArm.rotation.x) * ease;
      visual.body.position.y = moving ? Math.abs(Math.sin(visual.phase)) * 0.025 : 0;
    }
    for (const id of [...visuals.keys()]) if (!alive.has(id)) removeVisual(id);
  }

  return {
    get state() {
      return state;
    },
    update(deltaSeconds, nextPatrol, wantedUnits, target) {
      patrol = nextPatrol;
      const footState: FootPoliceState = foot.update(deltaSeconds, patrol, wantedUnits, target);
      sync(footState.officers, Math.min(Math.max(deltaSeconds, 0), 0.25));
      const nearest = target
        ? Math.min(
            Infinity,
            ...footState.officers.map((officer) =>
              Math.abs(officer.position.y - target.position.y) > 3
                ? Infinity
                : Math.hypot(
                    officer.position.x - target.position.x,
                    officer.position.z - target.position.z,
                  ),
            ),
          )
        : Infinity;
      const footEngaged = footState.officers.length > 0 && nearest <= 24;
      state = {
        officers: footState.officers,
        sighted: footState.sighted || patrol.sighted,
        arrest: footEngaged ? footState.arrest : patrol.arrest,
        patrolArrest: patrol.arrest,
        footArrest: footState.arrest,
      };
      return state;
    },
    dispose() {
      foot.dispose();
      for (const id of [...visuals.keys()]) removeVisual(id);
      for (const geometry of parts.geometries) geometry.dispose();
      for (const material of parts.materials) material.dispose();
    },
  };
}
