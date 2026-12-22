import type { Vec2, Vec3 } from "../../contracts";

/** An upright cylinder that stops the car and the player: a trunk, a lamp, a bollard. */
export interface SolidPost extends Vec3 {
  readonly radius: number;
  readonly height: number;
}

/** Posts of one tile. The square's furniture joins after its tile has loaded. */
export interface SolidPosts {
  readonly posts: readonly SolidPost[];
  add(posts: readonly SolidPost[]): void;
  /** Hears about the posts already here and about each later batch. */
  listen(hear: (posts: readonly SolidPost[]) => void): void;
}

export function createSolidPosts(initial: readonly SolidPost[] = []): SolidPosts {
  const posts = [...initial];
  let listener: ((posts: readonly SolidPost[]) => void) | undefined;
  return {
    posts,
    add(more) {
      posts.push(...more);
      listener?.(more);
    },
    listen(hear) {
      listener = hear;
      hear(posts);
    },
  };
}

/**
 * Bends a step so that it ends outside every post. Only the end point counts,
 * so someone who starts inside one, after a teleport say, simply walks out.
 */
export function pushOutOfPosts(
  target: Vec3,
  reach: number,
  near: (x: number, z: number) => Iterable<SolidPost>,
): Vec2 {
  let { x, z } = target;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const post of near(x, z)) {
      if (target.y > post.y + post.height || target.y + 1.7 < post.y) continue;
      const dx = x - post.x;
      const dz = z - post.z;
      const distance = Math.hypot(dx, dz);
      const clear = post.radius + reach;
      if (distance >= clear - 1e-6) continue;
      x = post.x + (distance > 1e-4 ? dx / distance : 1) * clear;
      z = post.z + (distance > 1e-4 ? dz / distance : 0) * clear;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}
