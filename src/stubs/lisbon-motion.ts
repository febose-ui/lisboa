import { Mesh, Vector3, type Box3, type BufferGeometry, type Matrix4, type Object3D } from "three";
import type { ChunkId, TerrainSampler, Vec2, Vec3 } from "../contracts";
import { createTerrainPhysics, type CharacterPhysics } from "../player";

export function createStreetPhysics(
  rapier: typeof import("@dimforge/rapier3d"),
  world: import("@dimforge/rapier3d").World,
) {
  const tiles = new Map<ChunkId, ReturnType<typeof world.createCollider>[]>();
  const statics = new Map<string, ReturnType<typeof world.createCollider>[]>();
  const walls = new Set<number>();
  const fixedWalls = new Map<number, Box3>();
  const decks = new Map<number, Box3>();
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const isWall = (collider: { handle: number }) => walls.has(collider.handle);

  function rotationAt(yaw: number, pitch: number) {
    const cy = Math.cos(yaw / 2);
    const sy = Math.sin(yaw / 2);
    const cp = Math.cos(pitch / 2);
    const sp = Math.sin(pitch / 2);
    return { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
  }

  function rememberWall(
    collider: { handle: number },
    geometry: BufferGeometry,
    transform?: Matrix4,
  ) {
    walls.add(collider.handle);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (bounds)
      fixedWalls.set(collider.handle, transform ? bounds.clone().applyMatrix4(transform) : bounds);
  }

  function laneOpen(points: readonly Vec3[], halfWidth: number) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.001) continue;
      const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.85, z: (a.z + b.z) / 2 };
      const rotation = rotationAt(Math.atan2(-dx, -dz), Math.atan2(b.y - a.y, length));
      const box = new rapier.Cuboid(halfWidth, 0.6, Math.hypot(length, b.y - a.y) / 2);
      const rx = Math.abs(dx) / 2 + halfWidth + 0.6;
      const rz = Math.abs(dz) / 2 + halfWidth + 0.6;
      for (const [handle, { min, max }] of fixedWalls) {
        if (
          centre.x + rx < min.x ||
          centre.x - rx > max.x ||
          centre.z + rz < min.z ||
          centre.z - rz > max.z
        )
          continue;
        if (world.getCollider(handle).intersectsShape(box, centre, rotation)) return false;
      }
    }
    return true;
  }

  function rememberDeck(collider: { handle: number }, geometry: BufferGeometry) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox && !geometry.boundingBox.isEmpty())
      decks.set(collider.handle, geometry.boundingBox);
  }

  function deckSupport(x: number, z: number, feetY: number, drop = 2) {
    const high = feetY + 0.45;
    const low = feetY - drop;
    // Immediately after streaming, the world's broad phase still describes the
    // previous street. Test candidate colliders directly and keep the highest
    // surface where the gangway and floating pontoon overlap.
    let ray: import("@dimforge/rapier3d").Ray | undefined;
    let support: { height: number; normal: Vec3 } | undefined;
    for (const [handle, { min, max }] of decks) {
      if (x < min.x || x > max.x || z < min.z || z > max.z || high < min.y || low > max.y) continue;
      ray ??= new rapier.Ray({ x, y: high, z }, { x: 0, y: -1, z: 0 });
      const hit = world.getCollider(handle).castRayAndGetNormal(ray, high - low, false);
      if (!hit || hit.normal.y <= 0.62) continue;
      const height = high - hit.timeOfImpact;
      if (!support || height > support.height) support = { height, normal: hit.normal };
    }
    return support;
  }

  function addMesh(geometry: BufferGeometry, indexCount?: number, transform?: Matrix4) {
    const vertices = new Float32Array(geometry.getAttribute("position").array);
    if (transform) {
      const point = new Vector3();
      for (let i = 0; i < vertices.length; i += 3) {
        point.fromArray(vertices, i).applyMatrix4(transform).toArray(vertices, i);
      }
    }
    const index = geometry.getIndex();
    const triangles = index
      ? new Uint32Array(index.array.subarray(0, indexCount ?? index.count))
      : new Uint32Array(vertices.length / 3);
    if (!index) for (let i = 0; i < triangles.length; i++) triangles[i] = i;
    return world.createCollider(
      rapier.ColliderDesc.trimesh(vertices, triangles, rapier.TriMeshFlags.FIX_INTERNAL_EDGES),
    );
  }

  return {
    laneOpen,
    add(
      id: ChunkId,
      ground: BufferGeometry,
      surfaceIndexCount: number,
      buildings?: BufferGeometry,
      landmarks: readonly Object3D[] = [],
      elevatedRoad?: BufferGeometry | null,
      buildingImpostors?: BufferGeometry,
    ) {
      const colliders = [addMesh(ground, surfaceIndexCount)];
      if (elevatedRoad) {
        const deck = addMesh(elevatedRoad);
        colliders.push(deck);
        rememberDeck(deck, elevatedRoad);
      }
      for (const wallsGeometry of [buildings, buildingImpostors]) {
        if (!wallsGeometry?.getAttribute("position").count) continue;
        const collider = addMesh(wallsGeometry);
        rememberWall(collider, wallsGeometry);
        colliders.push(collider);
      }
      for (const landmark of landmarks) {
        landmark.updateWorldMatrix(true, true);
        landmark.traverse((object) => {
          if (!(object instanceof Mesh) || !object.geometry.getAttribute("position").count) return;
          if (landmark.name === "arco-da-rua-augusta" && object.name !== "arco:mass") return;
          const collider = addMesh(object.geometry, undefined, object.matrixWorld);
          rememberWall(collider, object.geometry, object.matrixWorld);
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
        if (kind === "wall") rememberWall(collider, geometry);
        if (kind === "deck") rememberDeck(collider, geometry);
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
          const rotation = rotationAt(yaw, pitch);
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
        fixedWalls.delete(collider.handle);
        decks.delete(collider.handle);
        world.removeCollider(collider, true);
      }
      statics.delete(key);
    },
    remove(id: ChunkId) {
      for (const collider of tiles.get(id) ?? []) {
        walls.delete(collider.handle);
        fixedWalls.delete(collider.handle);
        decks.delete(collider.handle);
        world.removeCollider(collider, true);
      }
      tiles.delete(id);
    },
    isDeck(handle: number) {
      return decks.has(handle);
    },
    deckSupport,
    /** Deck surfaces reaching into a square around a point. */
    deckCount(near: Vec2, radius: number) {
      let count = 0;
      for (const { min, max } of decks.values())
        if (
          max.x > near.x - radius &&
          min.x < near.x + radius &&
          max.z > near.z - radius &&
          min.z < near.z + radius
        )
          count += 1;
      return count;
    },
    // Check the collider directly. The broad phase may still describe the
    // previous tile when a teleport has just streamed a miradouro or terrace.
    overlapsLandmark(base: Vec3, heading: number, half: Vec3) {
      const centre = { ...base, y: base.y + half.y + 0.12 };
      const box = new rapier.Cuboid(half.x, half.y, half.z);
      const rotation = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
      for (const parts of statics.values()) {
        for (const part of parts) {
          if (isWall(part) && part.intersectsShape(box, centre, rotation)) return true;
        }
      }
      return false;
    },
    ballSweep(radius: number) {
      const shape = new rapier.Ball(radius);
      const blocksBall = (collider: import("@dimforge/rapier3d").Collider) =>
        isWall(collider) || decks.has(collider.handle) || !!collider.parent()?.isDynamic();
      return (from: Vec3, delta: Vec3) =>
        world.castShape(
          from,
          identity,
          delta,
          shape,
          0.005,
          1,
          false,
          undefined,
          undefined,
          undefined,
          undefined,
          blocksBall,
        );
    },
    obstacleProbe(origin: Vec3, direction: Vec3, distance: number) {
      const ray = new rapier.Ray(origin, direction);
      return world.castRay(ray, distance, true, undefined, undefined, undefined, undefined, isWall)
        ?.timeOfImpact;
    },
    character(
      sampler: TerrainSampler,
      floor?: (x: number, z: number) => number | undefined,
    ): CharacterPhysics {
      const terrain = createTerrainPhysics(sampler, {
        elevatedSupport(x, z, feetY) {
          const height = floor?.(x, z);
          return height === undefined
            ? deckSupport(x, z, feetY)
            : { height, normal: { x: 0, y: 1, z: 0 } };
        },
      });
      const capsule = new rapier.Capsule(0.57, 0.32);
      function wallRay(from: Vec3, direction: Vec3, distance: number) {
        return world.castRayAndGetNormal(
          new rapier.Ray(from, direction),
          distance,
          false,
          undefined,
          undefined,
          undefined,
          undefined,
          isWall,
        );
      }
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
      return {
        sampleGround: terrain.sampleGround,
        coverNormal(from, direction) {
          const hit = wallRay({ ...from, y: from.y + 0.64 }, direction, 0.96);
          if (!hit || hit.collider.parent()?.isKinematic()) return undefined;
          const length = Math.hypot(hit.normal.x, hit.normal.z);
          if (length < 0.82) return undefined;
          return { x: hit.normal.x / length, y: 0, z: hit.normal.z / length };
        },
        vault(from, direction, maxRise) {
          const wall = wallRay({ ...from, y: from.y + 0.36 }, direction, 0.68);
          if (!wall || wall.collider.parent()?.isKinematic()) return undefined;
          const inset = wall.timeOfImpact + 0.1;
          const high = from.y + maxRise + 0.05;
          const ray = new rapier.Ray(
            { x: from.x + direction.x * inset, y: high, z: from.z + direction.z * inset },
            { x: 0, y: -1, z: 0 },
          );
          const surface = world.castRay(
            ray,
            maxRise,
            true,
            undefined,
            undefined,
            undefined,
            undefined,
            (collider) => collider.handle === wall.collider.handle,
          );
          if (!surface) return undefined;
          const top = high - surface.timeOfImpact + 0.12;
          if (top > from.y + maxRise || sweep({ ...from, y: top }, { x: 0, y: 0.01, z: 0 }))
            return undefined;
          for (let distance = 1.15; distance <= 2.2; distance += 0.3) {
            const dx = direction.x * distance;
            const dz = direction.z * distance;
            if (sweep({ ...from, y: top }, { x: dx, y: 0, z: dz })) return undefined;
            const x = from.x + dx;
            const z = from.z + dz;
            const ground = terrain.sampleGround(x, z, from.y);
            if (!ground || Math.abs(ground.height - from.y) > maxRise || ground.normal.y < 0.71)
              continue;
            const blocked = world.intersectionWithShape(
              { x, y: ground.height + 0.9, z },
              identity,
              capsule,
              undefined,
              undefined,
              undefined,
              undefined,
              isWall,
            );
            if (!blocked) return { landing: { x, y: ground.height, z }, top };
          }
          return undefined;
        },
        move(from, displacement, options) {
          const slope = terrain.move(from, displacement, options);
          const delta = { x: slope.position.x - from.x, y: 0, z: slope.position.z - from.z };
          if (Math.hypot(delta.x, delta.z) < 1e-5) return slope;
          const hit = sweep(from, delta);
          if (!hit) return slope;
          const moveFraction = Math.max(0, hit.time_of_impact - 0.001);
          const contact = {
            x: from.x + delta.x * moveFraction,
            y: from.y,
            z: from.z + delta.z * moveFraction,
          };
          const nx = hit.normal1.x;
          const nz = hit.normal1.z;
          const normalLengthSquared = nx * nx + nz * nz;
          if (normalLengthSquared < 1e-4)
            return { position: contact, blocked: true, block: { kind: "obstacle", height: 2 } };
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
          return { position, blocked: true, block: { kind: "obstacle", height: 2 } };
        },
      };
    },
  };
}
