import * as THREE from "three";
import { createPlayerRig, type PlayerRig } from "./rig";
import {
  characterById,
  DEFAULT_CHARACTER,
  type CharacterDefinition,
  type CharacterId,
} from "./roster";

interface AccessoryParts {
  readonly geometries: THREE.BufferGeometry[];
  readonly materials: THREE.Material[];
}

function material(
  parts: AccessoryParts,
  options: THREE.MeshStandardMaterialParameters,
): THREE.MeshStandardMaterial {
  const value = new THREE.MeshStandardMaterial(options);
  parts.materials.push(value);
  return value;
}

function addMesh(
  parts: AccessoryParts,
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  surface: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  parts.geometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, surface);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Carris 28E driver: peaked cap, yellow uniform vest and a ticket pouch. */
function buildTramAccessories(
  rig: PlayerRig,
  character: CharacterDefinition,
  parts: AccessoryParts,
) {
  const { palette } = character;
  const yellow = material(parts, { color: palette.jacket, roughness: 0.72 });
  const dark = material(parts, { color: palette.jacketDark, roughness: 0.8 });
  const leather = material(parts, { color: palette.satchel, roughness: 0.68 });
  const gold = material(parts, { color: palette.buckle, roughness: 0.36, metalness: 0.3 });

  const cap = new THREE.Group();
  cap.name = "tram-cap";
  rig.parts.head.add(cap);
  addMesh(parts, cap, new THREE.CylinderGeometry(0.105, 0.12, 0.085, 14), yellow, 0, 0.135, 0.005);
  addMesh(parts, cap, new THREE.CylinderGeometry(0.121, 0.121, 0.028, 14), dark, 0, 0.098, 0.005);
  const brim = addMesh(parts, cap, new THREE.BoxGeometry(0.2, 0.018, 0.12), dark, 0, 0.088, -0.105);
  brim.rotation.x = -0.12;
  addMesh(parts, cap, new THREE.BoxGeometry(0.042, 0.036, 0.014), gold, 0, 0.13, -0.116);

  const vest = addMesh(
    parts,
    rig.parts.torso,
    new THREE.CylinderGeometry(0.215, 0.19, 0.4, 14),
    yellow,
    0,
    0.27,
    0,
  );
  vest.scale.z = 0.7;
  const belt = addMesh(
    parts,
    rig.parts.torso,
    new THREE.CylinderGeometry(0.196, 0.196, 0.045, 14),
    dark,
    0,
    0.085,
    0,
  );
  belt.scale.z = 0.7;
  for (const side of [-1, 1]) {
    addMesh(
      parts,
      rig.parts.torso,
      new THREE.BoxGeometry(0.022, 0.38, 0.02),
      dark,
      side * 0.062,
      0.27,
      -0.146,
    );
  }
  const pouch = addMesh(
    parts,
    rig.parts.torso,
    new THREE.BoxGeometry(0.1, 0.13, 0.065),
    leather,
    0.205,
    0.04,
    0.02,
  );
  pouch.rotation.z = -0.08;
  addMesh(parts, pouch, new THREE.BoxGeometry(0.045, 0.04, 0.016), gold, 0, 0.01, 0.04);
}

/** Alfama fadista: red fringed shawl, carnation in her hair and a long black skirt. */
function buildFadistaAccessories(
  rig: PlayerRig,
  character: CharacterDefinition,
  parts: AccessoryParts,
) {
  const { palette } = character;
  const red = material(parts, {
    color: palette.shirt,
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  const darkRed = material(parts, { color: palette.jacketDark, roughness: 0.88 });
  const black = material(parts, {
    color: palette.jacket,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const green = material(parts, { color: "#3f6b3a", roughness: 0.85 });

  const shawl = addMesh(
    parts,
    rig.parts.torso,
    new THREE.CylinderGeometry(0.15, 0.33, 0.36, 16, 1, true),
    red,
    0,
    0.43,
    0,
  );
  shawl.scale.z = 0.72;
  for (let index = 0; index < 12; index++) {
    const angle = (index / 12) * Math.PI * 2;
    addMesh(
      parts,
      rig.parts.torso,
      new THREE.BoxGeometry(0.022, 0.075, 0.022),
      darkRed,
      Math.sin(angle) * 0.325,
      0.225,
      Math.cos(angle) * 0.325 * 0.72,
    );
  }

  const flower = new THREE.Group();
  flower.name = "fado-carnation";
  rig.parts.head.add(flower);
  addMesh(parts, flower, new THREE.SphereGeometry(0.036, 8, 6), red, 0.098, 0.108, 0.012);
  const leaf = addMesh(
    parts,
    flower,
    new THREE.ConeGeometry(0.018, 0.06, 5),
    green,
    0.112,
    0.078,
    0.02,
  );
  leaf.rotation.z = -0.5;

  const skirt = addMesh(
    parts,
    rig.parts.hips,
    new THREE.CylinderGeometry(0.19, 0.31, 0.62, 16, 1, true),
    black,
    0,
    -0.3,
    0,
  );
  skirt.scale.z = 0.85;
  const hem = addMesh(
    parts,
    rig.parts.hips,
    new THREE.TorusGeometry(0.31, 0.012, 6, 20),
    red,
    0,
    -0.61,
    0,
  );
  hem.rotation.x = Math.PI / 2;
  hem.scale.z = 0.85;
}

/** Builds one character's rig with its own palette and original accessories. */
export function createCharacterRig(id: CharacterId): PlayerRig {
  const character = characterById(id) ?? DEFAULT_CHARACTER;
  const rig = createPlayerRig(character);
  rig.group.name = "lisboa-player";
  rig.group.userData.characterId = character.id;
  const parts: AccessoryParts = { geometries: [], materials: [] };
  if (character.accessory === "tram") buildTramAccessories(rig, character, parts);
  else if (character.accessory === "fadista") buildFadistaAccessories(rig, character, parts);
  return {
    group: rig.group,
    parts: rig.parts,
    height: rig.height,
    dispose() {
      rig.dispose();
      for (const geometry of parts.geometries) geometry.dispose();
      for (const material of parts.materials) material.dispose();
    },
  };
}
