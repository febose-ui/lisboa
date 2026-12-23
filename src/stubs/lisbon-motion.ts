import { Mesh, Vector3, type BufferGeometry, type Matrix4, type Object3D } from "three";
import type { ChunkId, TerrainSampler, Vec3 } from "../contracts";
import { createCapsulePhysics, createTerrainPhysics, type CharacterPhysics } from "../player";
import { pushOutOfPosts, type SolidPost, type SolidPosts } from "../world/props/solids";

/** Metres per cell of the grid that finds the posts beside the player. */
const POST_CELL = 6;
/** A deck this far above someone's feet is a step up; any higher and it is overhead. */
const DECK_REACH = 1;
const postCell = (x: number, z: number) =>
  `${Math.floor(x / POST_CELL)},${Math.floor(z / POST_CELL)}`;

export function createStreetPhysics(
  rapier: typeof import("@dimforge/rapier3d"),
  world: import("@dimforge/rapier3d").World,
) {
  const tiles = new Map<ChunkId, ReturnType<typeof world.createCollider>[]>();
  const statics = new Map<string, ReturnType<typeof world.createCollider>[]>();
  const walls = new Set<number>();
  const decks = new Set<number>();
  // Trunks, lamps and furniture. The camera passes through them, so they are not
  // walls, but the car, the player and the ball stop at them.
  const postHandles = new Set<number>();
  const postTiles = new Map<ChunkId, SolidPost[]>();
  const postGrid = new Map<string, Set<SolidPost>>();
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const isWall = (collider: { handle: number }) => walls.has(collider.handle);
  const isSolid = (collider: { handle: number }) =>
    isWall(collider) || postHandles.has(collider.handle);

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

  function addPosts(id: ChunkId, posts: readonly SolidPost[]) {
    const colliders = tiles.get(id);
    const known = postTiles.get(id);
    // The tile may have gone before its last furniture arrived.
    if (!colliders || !known) return;
    for (const post of posts) {
      const half = post.height / 2 + 0.5;
      const collider = world.createCollider(
        rapier.ColliderDesc.cylinder(half, post.radius)
          .setTranslation(post.x, post.y - 1 + half, post.z)
          .setFriction(0.3),
      );
      postHandles.add(collider.handle);
      colliders.push(collider);
      known.push(post);
      const cell = postCell(post.x, post.z);
      const bucket = postGrid.get(cell);
      if (bucket) bucket.add(post);
      else postGrid.set(cell, new Set([post]));
    }
  }

  function* postsNear(x: number, z: number) {
    for (const dx of [-POST_CELL, 0, POST_CELL]) {
      for (const dz of [-POST_CELL, 0, POST_CELL]) {
        const bucket = postGrid.get(postCell(x + dx, z + dz));
        if (bucket) yield* bucket;
      }
    }
  }

  const isDeck = (collider: { handle: number }) => decks.has(collider.handle);
  /** The bridge or graded street that stands over the terrain at a point, if any. */
  function deckUnder(sampler: TerrainSampler, x: number, z: number, feet = -Infinity) {
    const ground = decks.size ? sampler.getHeightAt(x, z) : undefined;
    if (ground === undefined) return undefined;
    const top = Math.max(ground, feet) + DECK_REACH;
    const hit = world.castRayAndGetNormal(
      new rapier.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }),
      top - ground,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      isDeck,
    );
    if (!hit) return undefined;
    const { x: nx, y: ny, z: nz } = hit.normal;
    const up = ny < 0 ? -1 : 1;
    return { height: top - hit.timeOfImpact, normal: { x: nx * up, y: ny * up, z: nz * up } };
  }

  return {
    add(
      id: ChunkId,
      ground: BufferGeometry,
      surfaceIndexCount: number,
      buildings?: BufferGeometry,
      landmark?: Object3D,
      elevatedRoad?: BufferGeometry | null,
      galleries?: Object3D,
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
      for (const structure of [landmark, galleries]) {
        if (!structure) continue;
        structure.updateWorldMatrix(true, true);
        // A sculpted monument brings one plain shape to collide with.
        const plain =
          structure.getObjectByName("arco:mass") ?? structure.getObjectByName("torre:mass");
        structure.traverse((object) => {
          if (!(object instanceof Mesh) || !object.geometry.getAttribute("position").count) return;
          if (plain && object !== plain) return;
          const collider = addMesh(object.geometry, undefined, object.matrixWorld);
          walls.add(collider.handle);
          colliders.push(collider);
        });
      }
      tiles.set(id, colliders);
      postTiles.set(id, []);
      const solids = galleries?.userData.solids as SolidPosts | undefined;
      solids?.listen((posts) => addPosts(id, posts));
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
        postHandles.delete(collider.handle);
        world.removeCollider(collider, true);
      }
      tiles.delete(id);
      for (const post of postTiles.get(id) ?? []) {
        const cell = postCell(post.x, post.z);
        const bucket = postGrid.get(cell);
        bucket?.delete(post);
        if (!bucket?.size) postGrid.delete(cell);
      }
      postTiles.delete(id);
    },
    /** Posts that currently stop the car and the player. */
    get postCount() {
      return postHandles.size;
    },
    isDeck(handle: number) {
      return decks.has(handle);
    },
    ballSweep(radius: number) {
      const shape = new rapier.Ball(radius);
      const blocksBall = (collider: import("@dimforge/rapier3d").Collider) =>
        isSolid(collider) || isDeck(collider) || !!collider.parent()?.isDynamic();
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
      // Bridge decks and interior floors are solid to sight, shots and the camera too.
      const blocks = (collider: import("@dimforge/rapier3d").Collider) =>
        isWall(collider) || isDeck(collider);
      return world.castRay(ray, distance, true, undefined, undefined, undefined, undefined, blocks)
        ?.timeOfImpact;
    },
    /** The terrain with the streets graded just above it, for people crossing them. */
    streetLevel: (sampler: TerrainSampler): TerrainSampler => ({
      getHeightAt: (x, z) => deckUnder(sampler, x, z)?.height ?? sampler.getHeightAt(x, z),
      raycastGround: (...ray) => sampler.raycastGround(...ray),
    }),
    character(sampler: TerrainSampler): CharacterPhysics {
      let feet: number | undefined;
      const surface: TerrainSampler = {
        getHeightAt: (x, z) => deckUnder(sampler, x, z, feet)?.height ?? sampler.getHeightAt(x, z),
        raycastGround: (...ray) => sampler.raycastGround(...ray),
      };
      const capsule = createCapsulePhysics(rapier, world, surface, isWall);
      const bare = createTerrainPhysics(sampler);
      return {
        sampleGround: (x, z, at) => deckUnder(sampler, x, z, at) ?? bare.sampleGround(x, z),
        move(from, wanted, options) {
          feet = from.y;
          // Steps bend round trunks and lamps; walls and cars then stop them.
          const end = { x: from.x + wanted.x, y: from.y, z: from.z + wanted.z };
          const free = pushOutOfPosts(end, 0.34, postsNear);
          return capsule.move(
            from,
            { x: free.x - from.x, y: wanted.y, z: free.z - from.z },
            options,
          );
        },
      };
    },
  };
}
