import type { TrafficObstacle } from "../ai/traffic";
import type { GameRuntime } from "./runtime";

type Body = Pick<TrafficObstacle, "position" | "velocity">;
type Motor = NonNullable<GameRuntime["play"]["motor"]>;
type MutableObstacle = { -readonly [K in keyof TrafficObstacle]: TrafficObstacle[K] };

/** Scratch storage for synchronous traffic.step only. Positions and velocities
 * are borrowed for a single substep, never mutated by traffic. */
export function createObstacleBuffer() {
  const handles = new Set<Motor>();
  const obstacles: TrafficObstacle[] = [];
  const pool: MutableObstacle[] = [];
  let used = 0;
  let baseLength = 0;
  let baseUsed = 0;
  function append(
    kind: TrafficObstacle["kind"],
    state: Body,
    halfWidth: number,
    halfLength: number,
    heading?: number,
  ) {
    const item = (pool[used++] ??= {
      kind,
      position: state.position,
      velocity: state.velocity,
      halfWidth,
      halfLength,
    });
    item.kind = kind;
    item.position = state.position;
    item.velocity = state.velocity;
    item.halfWidth = halfWidth;
    item.halfLength = halfLength;
    item.heading = heading;
    obstacles.push(item);
  }
  return {
    prepare(transit: readonly TrafficObstacle[], crossers?: Iterable<{ state: Body }>) {
      used = 0;
      obstacles.length = 0;
      for (const car of transit) obstacles.push(car);
      if (crossers) for (const person of crossers) append("pedestrian", person.state, 0.35, 0.35);
      baseLength = obstacles.length;
      baseUsed = used;
    },
    step(
      runtime: Pick<GameRuntime, "play" | "owned" | "player">,
      driving: boolean,
      walking: boolean,
      focus: Body["position"],
    ) {
      const { play, owned, player } = runtime;
      used = baseUsed;
      obstacles.length = baseLength;
      if (driving && play.motor) {
        const { state, spec } = play.motor;
        append("player", state, spec.halfExtents.x, spec.halfExtents.z, state.heading);
      } else if (walking) append("player", player.state, 0.3, 0.3);
      handles.clear();
      if (play.motor) handles.add(play.motor);
      for (const { handle } of owned.values()) handles.add(handle);
      for (const parked of handles) {
        if (driving && parked === play.motor) continue;
        const { state, spec } = parked;
        if (Math.hypot(state.position.x - focus.x, state.position.z - focus.z) > 200) continue;
        append("parked", state, spec.halfExtents.x, spec.halfExtents.z, state.heading);
      }
      return obstacles;
    },
  };
}
