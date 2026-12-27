import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Texture,
  type Scene,
} from "three";
import { createSculptMaterials } from "../transit/lisbon/sculpted";
import { createKitMaterials } from "../world/landmarks/lisbon/kit";
import type { createStreetClusters } from "./street-clusters";

/** Three compiles hidden meshes. Supply the material and instance layouts of
 * the outer ring, distant traffic, tiled walls and landmarks absent at spawn. */
export function prepareCityPrograms(
  scene: Scene,
  clusters: ReturnType<typeof createStreetClusters> | undefined,
) {
  const group = new Group();
  group.visible = false;
  const geometry = new BoxGeometry();
  const kit = createKitMaterials();
  const transit = createSculptMaterials();
  const paint = new MeshStandardMaterial({ vertexColors: true });
  clusters?.apply(paint);
  const map = new Texture();
  const tiled = new MeshStandardMaterial({ map });
  const plaster = new MeshLambertMaterial({ vertexColors: true });
  const shore = new MeshLambertMaterial();
  const props = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  for (const material of [
    kit.floodlit,
    kit.iron,
    kit.paintwork,
    transit.painted,
    paint,
    tiled,
    props,
  ])
    group.add(new Mesh(geometry, material));
  const batches = [kit.matte, kit.paintwork, tiled, plaster, shore].map((material) => {
    const mesh = new InstancedMesh(geometry, material, 1);
    if (material === plaster || material === shore) mesh.setColorAt(0, new Color());
    group.add(mesh);
    return mesh;
  });
  scene.add(group);
  return () => {
    scene.remove(group);
    for (const mesh of batches) mesh.dispose();
    geometry.dispose();
    transit.dispose();
    for (const material of [...Object.values(kit), paint, tiled, plaster, shore, props])
      material.dispose();
    map.dispose();
  };
}
