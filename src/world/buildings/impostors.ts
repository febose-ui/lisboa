import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  Vector3,
} from "three";
import type { GeoArea, TerrainSampler, WorldChunk } from "../../contracts";
import { openRing } from "./footprint";
import { resolveBuildingHeight, tintForBuilding } from "./height";

type Rectangle = { x: number; z: number; width: number; depth: number; yaw: number };

function rectangle(area: GeoArea): Rectangle | undefined {
  if (area.footprint.holes.length || area.tags["roof:colour"] || area.tags["building:colour"])
    return;
  const ring = openRing(area.footprint.outer);
  if (ring.length !== 4) return;
  const [a, b, c, d] = [ring[0]!, ring[1]!, ring[2]!, ring[3]!];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const nx = d.x - a.x;
  const nz = d.z - a.z;
  const width = Math.hypot(dx, dz);
  const depth = Math.hypot(nx, nz);
  if (width < 2 || depth < 2 || Math.abs(dx * nx + dz * nz) > width * depth * 0.045) return;
  if (Math.hypot(a.x + c.x - b.x - d.x, a.z + c.z - b.z - d.z) > 0.45) return;
  return {
    x: (a.x + c.x) * 0.5,
    z: (a.z + c.z) * 0.5,
    width,
    depth,
    yaw: -Math.atan2(dz, dx),
  };
}

/** Reuse one silhouette for rectangular houses in the outer streaming ring. */
export function createBuildingImpostors() {
  const geometry = new BoxGeometry();
  const normals = geometry.getAttribute("normal");
  const colors = new Float32Array(normals.count * 3);
  for (let vertex = 0; vertex < normals.count; vertex++) {
    colors.set(normals.getY(vertex) > 0.5 ? [0.7, 0.37, 0.25] : [1, 0.98, 0.95], vertex * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.name = "lisbon:roof-and-plaster-silhouettes";
  const color = new Color();
  const transform = new Object3D();
  const point = new Vector3();

  return {
    build(chunk: WorldChunk, terrain: TerrainSampler) {
      const detailed: GeoArea[] = [];
      const entries: { box: Rectangle; area: GeoArea }[] = [];
      for (const area of chunk.buildings) {
        const box = rectangle(area);
        if (box) entries.push({ box, area });
        else detailed.push(area);
      }
      if (entries.length < 12 || entries.length < chunk.buildings.length * 0.2) return { chunk };

      const mesh = new InstancedMesh(geometry, material, entries.length);
      mesh.name = `building-impostors:${chunk.id}`;
      mesh.matrixAutoUpdate = false;
      // One static trimesh keeps the same street collision ownership as the tile.
      const template = geometry.getAttribute("position");
      const indices = geometry.getIndex()!;
      const positions = new Float32Array(entries.length * template.count * 3);
      const triangles = new Uint32Array(entries.length * indices.count);
      for (const [index, { box, area }] of entries.entries()) {
        const resolved = resolveBuildingHeight(area, { sampler: terrain });
        transform.position.set(box.x, (resolved.topY + resolved.baseY) / 2, box.z);
        transform.scale.set(box.width, resolved.topY - resolved.baseY, box.depth);
        transform.rotation.y = box.yaw;
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
        const base = tintForBuilding(area.id, resolved.district, "wall");
        mesh.setColorAt(
          index,
          color.setRGB(0.39 + base[0] * 0.35, 0.29 + base[1] * 0.35, 0.2 + base[2] * 0.35),
        );
        const positionOffset = index * template.count;
        for (let v = 0; v < template.count; v++) {
          point.fromBufferAttribute(template, v).applyMatrix4(transform.matrix);
          point.toArray(positions, (positionOffset + v) * 3);
        }
        for (let v = 0; v < indices.count; v++)
          triangles[index * indices.count + v] = positionOffset + indices.getX(v);
      }
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      const colliders = new BufferGeometry();
      colliders.setAttribute("position", new BufferAttribute(positions, 3));
      colliders.setIndex(new BufferAttribute(triangles, 1));
      return { chunk: { ...chunk, buildings: detailed }, mesh, colliders };
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
