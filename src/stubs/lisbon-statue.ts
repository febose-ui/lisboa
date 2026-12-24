import { BoxGeometry, CylinderGeometry, Group, LOD, Mesh, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artGeometry } from "../art/mesh";
import art from "../art/statue.json";
import type { Vec2 } from "../contracts";
import { floodlitMaterial } from "../world/landmarks/lisbon/kit";

/**
 * OSM way/663318739 maps the equestrian monument to D. José I (Machado de
 * Castro, 1775) as a `building=yes` footprint. Its centroid replaces that
 * footprint with an original sculpt from tools/blender/statue.py; the rider faces
 * the Tagus (+Z). It follows the real composition: a bronze king on a horse
 * stepping over serpents, and limestone flank groups led by a horse to the west
 * and an elephant to the east. Nothing is traced from photographs.
 */
export const DOM_JOSE_STATUE = {
  osmId: "way/663318739",
  centre: { x: 2.62, z: 10.39 } satisfies Vec2,
  /** Overall height above the square, from the platform to the plume. */
  heightM: 14,
} as const;

/** Beyond this camera distance the light casting stands in for the full sculpt. */
const FAR_M = 75;

/**
 * Plain blocks for physics and the camera: the steps, plinths, shaft and a mass
 * for each carved group. The sculpted skin would cost 60,000 triangles here.
 */
function solidGeometry(): BufferGeometry {
  const step = (radius: number, top: number) =>
    new CylinderGeometry(radius, radius, top, 32).translate(0, top / 2, 0).scale(1, 1, 0.833);
  const block = (w: number, d: number, low: number, high: number, x = 0) =>
    new BoxGeometry(w, high - low, d).translate(x, (low + high) / 2, 0);
  const parts = [
    step(7.5, 0.36),
    step(6.9, 0.72),
    step(6.3, 1.08),
    block(9.2, 6.3, 1.08, 2.26),
    block(8.4, 5.4, 2.26, 2.89),
    block(3.8, 5.2, 2.89, 7.6),
    block(1.9, 4.4, 2.89, 5.4, -2.95),
    block(1.9, 4.4, 2.89, 5.4, 2.95),
    block(1.6, 4.4, 7.6, 12.2),
  ];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

export function buildDomJoseStatue(groundY: number) {
  // Floodlit from the paving after dark, like the real square.
  const stone = floodlitMaterial({ roughness: 0.82 });
  const bronze = floodlitMaterial({ roughness: 0.46, metalness: 0.35 }, "#ffe2b8");
  const group = new Group();
  group.name = "landmark:dom-jose-i";
  const detail = new LOD();
  for (const [suffix, distance] of [
    ["", 0],
    ["-far", FAR_M],
  ] as const) {
    const level = new Group();
    for (const [key, material] of [
      ["stone", stone],
      ["bronze", bronze],
    ] as const) {
      const geometry = artGeometry(art, key + suffix);
      geometry.deleteAttribute("uv");
      const mesh = new Mesh(geometry, material);
      mesh.name = `dom-jose-i:${key}${suffix}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      level.add(mesh);
    }
    detail.addLevel(level, distance, 0.08);
  }
  group.add(detail);

  const { x, z } = DOM_JOSE_STATUE.centre;
  group.position.set(x, groundY, z);
  group.updateMatrixWorld(true);
  // Never drawn: handed to the physics world in place of the sculpt.
  const solid = new Mesh(solidGeometry(), stone);
  solid.name = "dom-jose-i:solid";
  solid.position.copy(group.position);
  solid.updateMatrixWorld(true);
  return {
    group,
    solid,
    /** Floodlight level, 0 by day to 1 after dark. */
    setNight(glow: number) {
      stone.emissiveIntensity = glow * 0.32;
      bronze.emissiveIntensity = glow * 0.45;
    },
    dispose() {
      for (const { object } of detail.levels)
        for (const mesh of object.children) (mesh as Mesh).geometry.dispose();
      solid.geometry.dispose();
      stone.dispose();
      bronze.dispose();
    },
  };
}
