import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  SphereGeometry,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec2, Vec3 } from "../contracts";

/**
 * Pigeons that peck about the open paving and burst into the air when someone
 * walks through them or a car comes close, and gulls that wheel over the
 * river. Original low-poly birds, one instanced draw per species; the wings
 * flap in the vertex shader.
 */

export interface BirdThreat {
  readonly position: Vec3;
  /** Metres within which the birds take off. */
  readonly radius: number;
}

interface Bird {
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vy: number;
  vz: number;
  flying: boolean;
  flight: number;
  landing?: Vec3;
  peck: number;
  hop: number;
  flap: number;
  rest: number;
}

export interface FlockOptions {
  readonly count: number;
  /** A random place to land (pigeons: open paving). */
  readonly spot: (random: () => number) => Vec2 | undefined;
  readonly height: (x: number, z: number) => number;
  readonly seed?: number;
  /** Gulls never settle on the ground: they circle at this height above it. */
  readonly soar?: number;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createFlock(options: FlockOptions) {
  const random = mulberry(options.seed ?? 0x5eed);
  const birds: Bird[] = [];
  let scatters = 0;

  function place(): Bird | undefined {
    // Pigeons gather in loose clumps: a few around each chosen spot.
    const spot = options.spot(random);
    if (!spot) return undefined;
    const x = spot.x + (random() - 0.5) * 3;
    const z = spot.z + (random() - 0.5) * 3;
    const ground = options.height(x, z);
    return {
      x,
      z,
      y: options.soar ? ground + options.soar + random() * 8 : ground,
      heading: random() * Math.PI * 2,
      vx: 0,
      vy: 0,
      vz: 0,
      flying: options.soar !== undefined,
      flight: 0,
      peck: random() * 3,
      hop: 0,
      flap: random() * 6,
      rest: random() * 2,
    };
  }

  function seed() {
    let guard = 0;
    while (birds.length < options.count && guard++ < options.count * 4) {
      const bird = place();
      if (!bird) break;
      birds.push(bird);
      // Clump: the next two land near this one.
      for (let k = 0; k < 2 && birds.length < options.count; k++) {
        const ground = options.height(bird.x, bird.z);
        birds.push({
          ...bird,
          x: bird.x + (random() - 0.5) * 2.4,
          z: bird.z + (random() - 0.5) * 2.4,
          y: options.soar ? bird.y + (random() - 0.5) * 6 : ground,
          heading: random() * Math.PI * 2,
          peck: random() * 3,
          flap: random() * 6,
        });
      }
    }
  }

  function takeOff(bird: Bird, from: Vec3) {
    const dx = bird.x - from.x;
    const dz = bird.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = 4.5 + random() * 2.5;
    const swerve = (random() - 0.5) * 1.2;
    const ax = dx / d;
    const az = dz / d;
    bird.vx = (ax * Math.cos(swerve) - az * Math.sin(swerve)) * speed;
    bird.vz = (az * Math.cos(swerve) + ax * Math.sin(swerve)) * speed;
    bird.vy = 3.2 + random() * 1.6;
    bird.flying = true;
    bird.flight = 3 + random() * 4;
    bird.landing = undefined;
    bird.heading = Math.atan2(-bird.vx, -bird.vz);
  }

  return {
    get birds(): readonly Readonly<Bird>[] {
      return birds;
    },
    /**
     * Sends birds that wandered more than `radius` from `focus` back to a fresh
     * spot, so a flock can follow the player along the river (R7 C9).
     * Returns how many moved.
     */
    recall(focus: Vec2, radius: number) {
      let moved = 0;
      for (let i = 0; i < birds.length; i++) {
        const bird = birds[i]!;
        if (Math.hypot(bird.x - focus.x, bird.z - focus.z) <= radius) continue;
        const fresh = place();
        if (!fresh) continue;
        birds[i] = fresh;
        moved++;
      }
      return moved;
    },
    get airborne() {
      return birds.filter((bird) => bird.flying).length;
    },
    get scatters() {
      return scatters;
    },
    update(dt: number, threats: readonly BirdThreat[] = []) {
      const step = Math.max(0, Math.min(0.1, dt));
      if (birds.length < options.count) seed();
      for (const bird of birds) {
        bird.flap += step * (bird.flying ? 16 : 0);
        if (options.soar !== undefined) {
          // Gulls: lazy circles with the odd glide, drifting with the wind.
          bird.flight -= step;
          if (bird.flight <= 0) {
            bird.flight = 4 + random() * 6;
            const turn = (random() - 0.5) * 0.8;
            bird.heading += turn;
          }
          bird.heading += step * 0.35;
          const speed = 6.5;
          bird.vx = -Math.sin(bird.heading) * speed;
          bird.vz = -Math.cos(bird.heading) * speed;
          bird.x += bird.vx * step;
          bird.z += bird.vz * step;
          const ground = options.height(bird.x, bird.z);
          const cruise = ground + options.soar;
          bird.y += (cruise + Math.sin(bird.flap * 0.05) * 4 - bird.y) * Math.min(1, step * 0.5);
          // Glide most of the time, flap in bursts.
          if (Math.sin(bird.flap * 0.07) > 0.2) bird.flap += step * 12;
          continue;
        }
        if (!bird.flying) {
          for (const threat of threats) {
            if (Math.abs(threat.position.y - bird.y) > 3) continue;
            if (
              Math.hypot(threat.position.x - bird.x, threat.position.z - bird.z) < threat.radius
            ) {
              takeOff(bird, threat.position);
              scatters++;
              // The neighbours go too.
              for (const other of birds) {
                if (!other.flying && Math.hypot(other.x - bird.x, other.z - bird.z) < 3.5)
                  takeOff(other, threat.position);
              }
              break;
            }
          }
        }
        if (bird.flying) {
          bird.flight -= step;
          if (bird.flight > 0) {
            bird.vy += (1.2 - bird.vy) * Math.min(1, step * 0.9);
          } else {
            if (!bird.landing) {
              const spot = options.spot(random);
              if (spot) bird.landing = { x: spot.x, y: options.height(spot.x, spot.z), z: spot.z };
            }
            const goal = bird.landing;
            if (goal) {
              const dx = goal.x - bird.x;
              const dz = goal.z - bird.z;
              const d = Math.hypot(dx, dz);
              const speed = Math.min(6, 1.2 + d * 0.5);
              bird.vx += ((dx / (d || 1)) * speed - bird.vx) * Math.min(1, step * 1.6);
              bird.vz += ((dz / (d || 1)) * speed - bird.vz) * Math.min(1, step * 1.6);
              bird.vy = (goal.y + Math.min(6, d * 0.35) - bird.y) * 1.2;
              if (d < 0.4 && bird.y - goal.y < 0.3) {
                bird.flying = false;
                bird.y = goal.y;
                bird.vx = bird.vy = bird.vz = 0;
                bird.rest = 1 + random() * 3;
              }
            }
          }
          bird.x += bird.vx * step;
          bird.y += bird.vy * step;
          bird.z += bird.vz * step;
          if (Math.hypot(bird.vx, bird.vz) > 0.3) bird.heading = Math.atan2(-bird.vx, -bird.vz);
          continue;
        }
        // On the ground: peck, then hop a short way.
        bird.peck += step * (2.2 + (bird.rest > 0 ? 0 : 1));
        bird.rest -= step;
        if (bird.rest <= 0 && random() < step * 0.6) {
          bird.hop = 0.35;
          bird.heading += (random() - 0.5) * 2;
        }
        if (bird.hop > 0) {
          bird.hop -= step;
          bird.x += -Math.sin(bird.heading) * 0.9 * step;
          bird.z += -Math.cos(bird.heading) * 0.9 * step;
          bird.y =
            options.height(bird.x, bird.z) +
            Math.max(0, Math.sin((bird.hop / 0.35) * Math.PI)) * 0.06;
        }
      }
    },
  };
}

export type Flock = ReturnType<typeof createFlock>;

/** Feet at the origin, beak towards −Z. Wing vertices carry `birdWing` = ±1. */
function birdGeometry(kind: "pigeon" | "gull") {
  const gull = kind === "gull";
  const parts: BufferGeometry[] = [];
  const add = (geometry: BufferGeometry, color: Color, wing = 0) => {
    geometry.deleteAttribute("uv");
    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setAttribute(
      "birdWing",
      new Float32BufferAttribute(new Float32Array(count).fill(wing), 1),
    );
    if (geometry.index) {
      const flat = geometry.toNonIndexed();
      geometry.dispose();
      parts.push(flat);
    } else parts.push(geometry);
  };
  const body = new Color(gull ? 0xf1f1ec : 0x8a8f99);
  const dark = new Color(gull ? 0x9aa3ab : 0x5d626c);
  const neck = new Color(gull ? 0xf6f6f2 : 0x4f6a63);
  const beak = new Color(gull ? 0xe7b93a : 0x3a3434);
  const legs = new Color(gull ? 0xd9a04a : 0xc0524a);
  const s = gull ? 1.6 : 1;
  add(
    new SphereGeometry(1, 8, 6)
      .scale(0.075 * s, 0.07 * s, 0.15 * s)
      .translate(0, 0.12 * s, 0.01 * s),
    body,
  );
  add(
    new SphereGeometry(1, 7, 5)
      .scale(0.048 * s, 0.05 * s, 0.05 * s)
      .translate(0, 0.2 * s, -0.11 * s),
    neck,
  );
  add(
    new SphereGeometry(1, 4, 3)
      .scale(0.012 * s, 0.012 * s, 0.03 * s)
      .translate(0, 0.2 * s, -0.17 * s),
    beak,
  );
  add(
    new SphereGeometry(1, 5, 3)
      .scale(0.05 * s, 0.015 * s, 0.09 * s)
      .translate(0, 0.13 * s, 0.17 * s),
    dark,
  );
  for (const side of [-1, 1]) {
    // Wing: a flat tapered panel hinged at the shoulder (x = ±0.05).
    const wing = new BufferGeometry();
    const span = gull ? 0.62 : 0.3;
    const root = 0.05 * s;
    const positions = [
      side * root,
      0.15 * s,
      -0.06 * s,
      side * (root + span),
      0.15 * s,
      0.02 * s,
      side * root,
      0.15 * s,
      0.09 * s,
      side * (root + span),
      0.15 * s,
      0.02 * s,
      side * (root + span * 0.7),
      0.15 * s,
      0.1 * s,
      side * root,
      0.15 * s,
      0.09 * s,
    ];
    wing.setAttribute("position", new Float32BufferAttribute(positions, 3));
    wing.computeVertexNormals();
    add(wing, dark, side);
    add(
      new SphereGeometry(1, 3, 2).scale(0.008, 0.06, 0.008).translate(side * 0.025, 0.04, 0.01),
      legs,
    );
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  return geometry;
}

function birdMaterial() {
  const material = new MeshLambertMaterial({ vertexColors: true, side: 2 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float birdWing;
        attribute vec2 birdMotion;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        if (birdWing != 0.0) {
          // Roll the wing about the shoulder hinge; folded on the ground.
          float angle = birdMotion.x * birdWing;
          vec2 p = transformed.xy - vec2(birdWing * 0.05, 0.15);
          float c = cos(angle);
          float s = sin(angle);
          transformed.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + vec2(birdWing * 0.05, 0.15);
          transformed.x = mix(birdWing * 0.06 + transformed.x * 0.15, transformed.x, birdMotion.y);
        }`,
      );
  };
  return material;
}

/** One instanced draw for a flock. */
export function createFlockMesh(scene: Scene, kind: "pigeon" | "gull", capacity: number) {
  const geometry = birdGeometry(kind);
  const motion = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("birdMotion", motion);
  const material = birdMaterial();
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = `birds:${kind}`;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  scene.add(mesh);
  const helper = new Object3D();
  const tint = new Color();
  return {
    mesh,
    sync(flock: Flock, focus: Vec2, cull = 160) {
      let used = 0;
      for (const bird of flock.birds) {
        if (used >= capacity) break;
        if ((bird.x - focus.x) ** 2 + (bird.z - focus.z) ** 2 > cull * cull) continue;
        helper.position.set(bird.x, bird.y, bird.z);
        const bob = bird.flying ? 0 : Math.max(0, Math.sin(bird.peck * 3)) * 0.5;
        helper.rotation.set(bird.flying ? -0.12 : bob, bird.heading, 0, "YXZ");
        helper.updateMatrix();
        mesh.setMatrixAt(used, helper.matrix);
        const wingbeat = bird.flying ? Math.sin(bird.flap) * 0.9 + 0.1 : 0;
        motion.setXY(used, wingbeat, bird.flying ? 1 : 0);
        if (kind === "pigeon") {
          const hash = Math.abs(Math.sin(used * 12.9898) * 43758.5453) % 1;
          tint.setRGB(1, 1, 1);
          if (hash > 0.86) tint.setRGB(0.7, 0.55, 0.45);
          else if (hash > 0.78) tint.setRGB(1.35, 1.35, 1.32);
          else tint.setScalar(0.85 + hash * 0.3);
          mesh.setColorAt(used, tint);
        }
        used++;
      }
      mesh.count = used;
      mesh.instanceMatrix.needsUpdate = true;
      motion.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return used;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
