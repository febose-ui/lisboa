import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  type BufferGeometry,
  type Scene,
} from "three";
import type { BoundsXZ, ChunkId, Vec3 } from "../contracts";
import { MeshKit } from "../world/landmarks/lisbon/kit";
import { behindWall, type Wall } from "../game/wall-visibility";
import { FACADE_LAYOUT } from "./lisbon-style";

type Facade = Wall;

export function stoneworkFacades(geometry: BufferGeometry, bounds: BoundsXZ): Facade[] {
  const positions = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const walls = geometry.getAttribute("lisbonFacade");
  const indices = geometry.getIndex();
  if (!indices || !walls) return [];

  const facades: Facade[] = [];
  for (let offset = 0; offset + 5 < indices.count; offset += 3) {
    const a = indices.getX(offset);
    const c = indices.getX(offset + 2);
    const width = walls.getZ(a);
    const height = walls.getW(a);
    // The building builder emits each wall as [a, b, c, a, c, d].
    if (
      width < 1.65 ||
      height < 3 ||
      a !== indices.getX(offset + 3) ||
      c !== indices.getX(offset + 4)
    )
      continue;
    offset += 3;
    const ax = positions.getX(a);
    const az = positions.getZ(a);
    const cx = positions.getX(c);
    const cz = positions.getZ(c);
    // Omit end caps inserted where an OSM footprint crosses a tile boundary.
    const seam =
      (Math.abs(ax - cx) < 0.001 &&
        Math.min(Math.abs(ax - bounds.minX), Math.abs(ax - bounds.maxX)) < 0.001) ||
      (Math.abs(az - cz) < 0.001 &&
        Math.min(Math.abs(az - bounds.minZ), Math.abs(az - bounds.maxZ)) < 0.001);
    if (seam) continue;
    const nx = normals.getX(a);
    const nz = normals.getZ(a);
    facades.push({
      x: ax + nz * walls.getX(a),
      y: positions.getY(a) - walls.getY(a),
      z: az - nx * walls.getX(a),
      nx,
      nz,
      width,
      height,
    });
  }
  return facades;
}

const RADIUS = 39;
const REFRESH = 5;
const MAX_LEDGES = 2300;
const MAX_BALCONIES = 180;

function balconyMesh() {
  const kit = new MeshKit();
  const iron = "#303832";
  kit.box(0, -0.015, -0.11, 0.3, 0.015, 0.14, 0, "#c8baa5");
  kit.box(0, 0.201, -0.225, 0.28, 0.008, 0.021, 0, iron);
  kit.box(0, 0.036, -0.225, 0.27, 0.004, 0.012, 0, iron);
  for (let post = -3; post <= 3; post++) {
    kit.box(post * 0.086, 0.116, -0.225, 0.007, 0.084, 0.012, 0, iron);
  }
  for (const side of [-1, 1]) {
    kit.box(side * 0.267, 0.201, -0.112, 0.008, 0.007, 0.113, 0, iron);
  }
  const geometry = kit.build();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float reach = 1.0 - smoothstep(14.0, ${FACADE_LAYOUT.balcony.fade.toFixed(1)},
        distance(cameraPosition, instanceMatrix[3].xyz));
      transformed.z = mix(0.04, transformed.z, reach);`,
    );
  };
  material.customProgramCacheKey = () => "lisbon-balconies-v1";
  return new InstancedMesh(geometry, material, MAX_BALCONIES);
}

export function createLisbonStonework(scene: Scene) {
  const tiles = new Map<ChunkId, { bounds: BoundsXZ; walls: readonly Facade[] }>();
  const geometry = new BoxGeometry();
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      /* glsl */ `#include <begin_vertex>
      // Retreat to the existing painted band as the three-dimensional silhouette loses pixels.
      vec3 eye = cameraPosition - instanceMatrix[3].xyz;
      vec3 ledge = instanceMatrix[0].xyz;
      vec3 nearest = ledge * clamp(dot(eye, ledge) / dot(ledge, ledge), -0.5, 0.5);
      float reach = 1.0 - smoothstep(25.0, ${(RADIUS - REFRESH).toFixed(1)}, length(eye - nearest));
      transformed.z = mix(0.5, transformed.z, reach);`,
    );
  };
  material.customProgramCacheKey = () => "lisbon-stonework-v1";
  const mesh = new InstancedMesh(geometry, material, MAX_LEDGES);
  mesh.name = "lisbon:stonework";
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const balconies = balconyMesh();
  balconies.name = "lisbon:balconies";
  balconies.count = 0;
  balconies.instanceMatrix.setUsage(DynamicDrawUsage);
  balconies.frustumCulled = false;
  balconies.receiveShadow = true;
  scene.add(balconies);

  const transform = new Object3D();
  const stone = new Color("#c5b8a1");
  const limestone = new Color("#d2c8b7");
  const { bayWidth, maxGroundHeight, groundShare, floorHeight, sillHeight, balcony } =
    FACADE_LAYOUT;
  let previous: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  let dirty = true;
  const occluders: Wall[] = [];

  return {
    add(id: ChunkId, bounds: BoundsXZ, buildings: BufferGeometry) {
      const walls = stoneworkFacades(buildings, bounds);
      if (walls.length) {
        tiles.set(id, { bounds, walls });
        dirty = true;
      }
      return walls;
    },
    remove(id: ChunkId) {
      if (tiles.delete(id)) dirty = true;
    },
    occludes(eye: Vec3, box: { min: Vec3; max: Vec3 }) {
      for (const wall of occluders) if (behindWall(eye, box, wall)) return true;
      return false;
    },
    update(camera: Vec3) {
      if (
        !dirty &&
        Math.hypot(camera.x - previous.x, camera.y - previous.y, camera.z - previous.z) < REFRESH
      )
        return;
      previous = { x: camera.x, y: camera.y, z: camera.z };
      dirty = false;
      let count = 0;
      let balconyCount = 0;
      occluders.length = 0;
      for (const { bounds, walls } of tiles.values()) {
        const dx = Math.max(bounds.minX - camera.x, 0, camera.x - bounds.maxX);
        const dz = Math.max(bounds.minZ - camera.z, 0, camera.z - bounds.maxZ);
        if (dx * dx + dz * dz > RADIUS ** 2) continue;
        for (const wall of walls) {
          const { x, y, z, nx, nz, width, height } = wall;
          const eyeX = camera.x - x;
          const eyeZ = camera.z - z;
          const facing = eyeX * nx + eyeZ * nz;
          const along = -eyeX * nz + eyeZ * nx;
          if (facing < -REFRESH || facing > RADIUS || along < -RADIUS || along > width + RADIUS)
            continue;
          if (width >= 5 && facing < 25 && along > -10 && along < width + 10) occluders.push(wall);
          const ground = Math.min(maxGroundHeight, height * groundShare);
          const floors = Math.max(1, Math.floor((height - ground) / floorHeight + 0.42));
          const storey = (height - ground) / floors;
          const bayCount = Math.max(1, Math.min(32, Math.floor(width / bayWidth + 0.5)));
          const bay = width / bayCount;
          const canHaveBalcony =
            height >= balcony.minHeight &&
            height <= balcony.maxHeight &&
            width <= balcony.maxWidth &&
            bay >= balcony.minBay;
          transform.rotation.y = Math.atan2(-nx, -nz);

          function ledge(
            centre: number,
            span: number,
            top: number,
            thick: number,
            depth: number,
            color: Color,
          ) {
            const delta = Math.max(Math.abs(centre - along) - span / 2, 0);
            if (
              count === MAX_LEDGES ||
              facing ** 2 + delta ** 2 + (camera.y - (y + top)) ** 2 > RADIUS ** 2
            )
              return;
            transform.position.set(
              x - nz * centre + nx * depth * 0.5,
              y + top - thick * 0.5,
              z + nx * centre + nz * depth * 0.5,
            );
            transform.scale.set(span, thick, depth + 0.046);
            transform.updateMatrix();
            mesh.setMatrixAt(count, transform.matrix);
            mesh.setColorAt(count++, color);
          }

          ledge(width / 2, width, height - 0.12, 0.12, 0.17, stone);
          ledge(width / 2, width, height - 0.052, 0.065, 0.24, limestone);
          if (height < 5 || height > 31) continue;
          ledge(width / 2, width - 0.05, ground + 0.045, 0.08, 0.078, stone);
          for (let floor = 0; floor < floors; floor++) {
            for (let column = 0; column < bayCount; column++) {
              const centre = (column + 0.5) * bay;
              const top = ground + (floor + sillHeight) * storey;
              ledge(centre, bay * 0.58, top, 0.085, 0.17, limestone);
              if (!canHaveBalcony || floor !== 0 || balconyCount === MAX_BALCONIES) continue;
              transform.position.set(x - nz * centre, y + top, z + nx * centre);
              if (transform.position.distanceToSquared(camera) > (balcony.fade + REFRESH + 2) ** 2)
                continue;
              transform.scale.set(bay, storey, 1);
              transform.updateMatrix();
              balconies.setMatrixAt(balconyCount++, transform.matrix);
            }
          }
        }
      }
      mesh.count = count;
      balconies.count = balconyCount;
      if (balconyCount) balconies.instanceMatrix.needsUpdate = true;
      if (!count) return;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    dispose() {
      scene.remove(mesh);
      mesh.dispose();
      scene.remove(balconies);
      balconies.dispose();
      balconies.geometry.dispose();
      balconies.material.dispose();
      geometry.dispose();
      material.dispose();
      tiles.clear();
    },
  };
}
