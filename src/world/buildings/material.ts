import * as THREE from "three";

/**
 * Round 1 massing material: unlit detail is unnecessary, vertex colours carry
 * the per-building grey variation and one material serves every chunk.
 */
export function createBuildingMassingMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });
  material.name = "buildings:massing";
  return material;
}

export function disposeBuildingMassingMaterial(material: THREE.Material): void {
  material.dispose();
}
