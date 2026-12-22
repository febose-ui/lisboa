import { BufferGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../contracts";
import type { FieldKind } from "../world/props";
import { cityModels } from "./lisbon-models";

/**
 * OSM way/663318739 maps the equestrian monument to D. José I (Machado de
 * Castro, 1775) as a `building=yes` footprint. The Blender sculpt
 * (tools/blender/monuments.py) stands on its centroid; the rider faces the Tagus.
 */
export const DOM_JOSE_STATUE = {
  osmId: "way/663318739",
  centre: { x: 2.62, z: 10.39 } satisfies Vec2,
  /** Overall height above the square, from the platform to the plume. */
  heightM: 14,
} as const;

function part(name: string): BufferGeometry | undefined {
  const mesh = cityModels.statue?.getObjectByName(name);
  return mesh instanceof Mesh ? (mesh.geometry as BufferGeometry) : undefined;
}

/** The monument at three levels of detail, or nothing when the model is missing. */
export function domJoseKind(finish: (material: MeshStandardMaterial) => MeshStandardMaterial) {
  const stone = finish(
    new MeshStandardMaterial({ color: "#e4dccb", roughness: 0.82, vertexColors: true }),
  );
  const bronze = finish(
    new MeshStandardMaterial({
      color: "#8fb3a0",
      roughness: 0.55,
      metalness: 0.2,
      vertexColors: true,
    }),
  );
  const pairs = ["", "-1", "-2"].map((level) => [part(`stone${level}`), part(`bronze${level}`)]);
  if (!pairs.every((pair): pair is [BufferGeometry, BufferGeometry] => pair.every(Boolean)))
    return undefined;
  const outline = mergeGeometries(
    pairs[1]!.map((geometry) => {
      const plain = new BufferGeometry().setIndex(geometry.getIndex());
      return plain.setAttribute("position", geometry.getAttribute("position"));
    }),
  );
  const kind: FieldKind = {
    name: "dom-jose-i",
    levels: pairs.map(([base, rider], level) => ({
      parts: [
        { geometry: base, material: stone },
        { geometry: rider, material: bronze },
      ],
      reach: [38, 130, Infinity][level]!,
    })),
    shadows: [{ geometry: outline, reach: Infinity }],
    radius: 11,
    middle: 7,
  };
  return kind;
}

/** Steps, pedestal and carved groups as plain blocks for the physics engine. */
export function domJoseCollision(groundY: number): Group | undefined {
  const plain = part("collider");
  if (!plain) return undefined;
  const group = new Group();
  group.name = "landmark:dom-jose-i:collision";
  group.position.set(DOM_JOSE_STATUE.centre.x, groundY, DOM_JOSE_STATUE.centre.z);
  group.add(new Mesh(plain));
  group.updateMatrixWorld(true);
  return group;
}
