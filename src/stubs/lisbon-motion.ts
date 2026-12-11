import { Mesh, Vector3, type BufferGeometry, type Matrix4, type Object3D } from "three";
import type { ChunkId, TerrainSampler, Vec3 } from "../contracts";
import {
  VAULT_MAX_DROP,
  VAULT_MAX_HEIGHT,
  createTerrainPhysics,
  type CharacterPhysics,
  type VaultTarget,
} from "../player";

export function createStreetPhysics(
  rapier: typeof import("@dimforge/rapier3d"),
  world: import("@dimforge/rapier3d").World,
) {
  const tiles = new Map<ChunkId, ReturnType<typeof world.createCollider>[]>();
  const statics = new Map<string, ReturnType<typeof world.createCollider>[]>();
  const walls = new Set<number>();
  const decks = new Set<number>();
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const isWall = (collider: { handle: number }) => walls.has(collider.handle);

  function addMesh(geometry: BufferGeometry, indexCount?: number, transform?: Matrix4) {
    const vertices = Float32Array.from(geometry.getAttribute("position").array);
    if (transform) {
      const point = new Vector3();
      for (let i = 0; i < vertices.length; i += 3) {
        point.fromArray(vertices, i).applyMatrix4(transform).toArray(vertices, i);
      }
    }
    const index = geometry.getIndex();
    const triangles = index
      ? Uint32Array.from(index.array.subarray(0, indexCount ?? index.count))
      : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    return world.createCollider(
      rapier.ColliderDesc.trimesh(vertices, triangles, rapier.TriMeshFlags.FIX_INTERNAL_EDGES),
    );
  }

  return {
    add(
      id: ChunkId,
      ground: BufferGeometry,
      surfaceIndexCount: number,
      buildings?: BufferGeometry,
      landmark?: Object3D,
      elevatedRoad?: BufferGeometry | null,
    ) {
      const colliders = [addMesh(ground, surfaceIndexCount)];
      if (elevatedRoad) {
        const deck = addMesh(elevatedRoad);
        colliders.push(deck);
        decks.add(deck.handle);
      }
      if (buildings?.getAttribute("position").count) {
        const collider = addMesh(buildings);
        walls.add(collider.handle);
        colliders.push(collider);
      }
      if (landmark) {
        landmark.updateWorldMatrix(true, true);
        landmark.traverse((object) => {
          if (!(object instanceof Mesh) || !object.geometry.getAttribute("position").count) return;
          if (landmark.name === "arco-da-rua-augusta" && object.name !== "arco:mass") return;
          const collider = addMesh(object.geometry, undefined, object.matrixWorld);
          walls.add(collider.handle);
          colliders.push(collider);
        });
      }
      tiles.set(id, colliders);
    },
    /** Static landmark colliders (bridge deck, castle walls…), keyed by landmark. */
    addStatic(
      key: string,
      parts: readonly { geometry: BufferGeometry; kind: "wall" | "deck" | "ground" }[],
    ) {
      const colliders = parts.map(({ geometry, kind }) => {
        const collider = addMesh(geometry);
        if (kind === "wall") walls.add(collider.handle);
        if (kind === "deck") decks.add(collider.handle);
        return collider;
      });
      statics.set(key, colliders);
    },
    /**
     * A moving solid box (tram, ferry): kinematic, so cars bounce off it and
     * the walking player's sweep stops at it. Call `set` every frame.
     */
    addKinematicBox(halfX: number, halfY: number, halfZ: number) {
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased());
      const collider = world.createCollider(
        rapier.ColliderDesc.cuboid(halfX, halfY, halfZ).setTranslation(0, halfY, 0),
        body,
      );
      walls.add(collider.handle);
      let placed = false;
      return {
        /** Base centre position and yaw about +Y (pitch optional, about local X). */
        set(position: Vec3, yaw: number, pitch = 0) {
          const cy = Math.cos(yaw / 2);
          const sy = Math.sin(yaw / 2);
          const cp = Math.cos(pitch / 2);
          const sp = Math.sin(pitch / 2);
          // q = yaw(Y) * pitch(X)
          const rotation = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
          if (!placed) {
            body.setTranslation(position, true);
            body.setRotation(rotation, true);
            placed = true;
          } else {
            body.setNextKinematicTranslation(position);
            body.setNextKinematicRotation(rotation);
          }
        },
        remove() {
          walls.delete(collider.handle);
          world.removeRigidBody(body);
        },
      };
    },
    removeStatic(key: string) {
      for (const collider of statics.get(key) ?? []) {
        walls.delete(collider.handle);
        decks.delete(collider.handle);
        world.removeCollider(collider, true);
      }
      statics.delete(key);
    },
    remove(id: ChunkId) {
      for (const collider of tiles.get(id) ?? []) {
        walls.delete(collider.handle);
        decks.delete(collider.handle);
        world.removeCollider(collider, true);
      }
      tiles.delete(id);
    },
    isDeck(handle: number) {
      return decks.has(handle);
    },
    obstacleProbe(origin: Vec3, direction: Vec3, distance: number) {
      const ray = new rapier.Ray(origin, direction);
      return world.castRay(ray, distance, true, undefined, undefined, undefined, undefined, isWall)
        ?.timeOfImpact;
    },
    character(sampler: TerrainSampler): CharacterPhysics {
      const terrain = createTerrainPhysics(sampler);
      const capsule = new rapier.Capsule(0.57, 0.32);
      function sweep(from: Vec3, delta: Vec3) {
        return world.castShape(
          { x: from.x, y: from.y + 0.9, z: from.z },
          identity,
          delta,
          capsule,
          0.015,
          1,
          false,
          undefined,
          undefined,
          undefined,
          undefined,
          isWall,
        );
      }
      function ray(origin: Vec3, direction: Vec3, length: number) {
        return world.castRay(
          new rapier.Ray(origin, direction),
          length,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          isWall,
        )?.timeOfImpact;
      }
      /** Low wall ahead with a clear standing spot behind it, or undefined. */
      function vaultTarget(from: Vec3, displacement: Vec3): VaultTarget | undefined {
        const length = Math.hypot(displacement.x, displacement.z);
        if (length < 1e-6) return undefined;
        const dir = { x: displacement.x / length, y: 0, z: displacement.z / length };
        const feet = terrain.sampleGround(from.x, from.z)?.height ?? from.y;
        const near = ray({ x: from.x, y: feet + 0.55, z: from.z }, dir, 1.2);
        if (near === undefined) return undefined;
        const clearance = feet + VAULT_MAX_HEIGHT + 0.25;
        if (ray({ x: from.x, y: clearance, z: from.z }, dir, near + 2.6) !== undefined)
          return undefined;
        const probe = {
          x: from.x + dir.x * (near + 0.12),
          y: clearance,
          z: from.z + dir.z * (near + 0.12),
        };
        const down = ray(probe, { x: 0, y: -1, z: 0 }, clearance - feet);
        const top = down !== undefined ? clearance - down : feet + VAULT_MAX_HEIGHT;
        if (top - feet < 0.45) return undefined;
        for (let reach = near + 0.15; reach <= near + 2.4; reach += 0.1) {
          const x = from.x + dir.x * reach;
          const z = from.z + dir.z * reach;
          const ground = terrain.sampleGround(x, z)?.height;
          if (ground === undefined) continue;
          if (ground < feet - VAULT_MAX_DROP || ground > top) return undefined;
          const centre = { x, y: ground + 0.9, z };
          const touching = world.intersectionWithShape(
            centre,
            identity,
            capsule,
            undefined,
            undefined,
            undefined,
            undefined,
            isWall,
          );
          if (touching) continue;
          if (ray({ x, y: ground + 0.3, z }, { x: 0, y: 1, z: 0 }, 2) !== undefined) continue;
          const back = { x: -dir.x, y: 0, z: -dir.z };
          if (ray({ x, y: ground + 0.55, z }, back, reach - near + 0.05) === undefined) continue;
          return { top, landing: { x, y: ground, z } };
        }
        return undefined;
      }
      return {
        sampleGround: terrain.sampleGround,
        move(from, displacement, options) {
          const slope = terrain.move(from, displacement, options);
          const delta = { x: slope.position.x - from.x, y: 0, z: slope.position.z - from.z };
          if (Math.hypot(delta.x, delta.z) < 1e-5) return slope;
          const hit = sweep(from, delta);
          if (!hit) return slope;
          const vault = options.probeVault ? vaultTarget(from, displacement) : undefined;
          const block = { kind: "obstacle" as const, height: 2, ...(vault ? { vault } : {}) };
          const moveFraction = Math.max(0, hit.time_of_impact - 0.001);
          const contact = {
            x: from.x + delta.x * moveFraction,
            y: from.y,
            z: from.z + delta.z * moveFraction,
          };
          const nx = hit.normal1.x;
          const nz = hit.normal1.z;
          const normalLengthSquared = nx * nx + nz * nz;
          if (normalLengthSquared < 1e-4) return { position: contact, blocked: true, block };
          const tangent = (delta.x * nx + delta.z * nz) / normalLengthSquared;
          const slide = {
            x: (delta.x - tangent * nx) * (1 - moveFraction),
            y: 0,
            z: (delta.z - tangent * nz) * (1 - moveFraction),
          };
          const secondHit = sweep(contact, slide);
          const slideFraction = secondHit ? Math.max(0, secondHit.time_of_impact - 0.001) : 1;
          const position = terrain.move(
            contact,
            { x: slide.x * slideFraction, y: 0, z: slide.z * slideFraction },
            options,
          ).position;
          return { position, blocked: true, block };
        },
      };
    },
  };
}
