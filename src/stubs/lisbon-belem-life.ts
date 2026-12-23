import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  Vector3,
  type Scene,
} from "three";
import {
  chunkIdAt,
  type ChunkStreamer,
  type GameClock,
  type TerrainSampler,
  type Vec2,
  type Vec3,
  type WorldChunk,
} from "../contracts";
import type { PedestrianVisual } from "../ai/peds/batch";
import type { PedestrianObstacle } from "../ai/peds/system";
import { weatherFootfall } from "../game/forecast";
import { MeshKit } from "../world/landmarks/lisbon/kit";
import type { PracaHazard } from "./lisbon-praca-life";
import type { StaticColliderHost } from "./lisbon-praca-props";
import { bakery, cycle, rest, terrace, tramStop, lanterns } from "./lisbon-belem-life-models";
import {
  local,
  promenade,
  safeFromCars,
  siteGround,
  sites,
  type Site,
} from "./lisbon-belem-life-plan";

type Options = {
  physics?: StaticColliderHost;
  water?: (x: number, z: number) => boolean | undefined;
  crowdScale?: number;
};
const areaNames = Object.keys(sites) as Site[];

function visitor(
  id: string,
  position: Vec3,
  heading: number,
  speed = 0,
  sit = false,
): PedestrianVisual {
  return {
    state: {
      id: "belem-" + id,
      position,
      heading,
      activity: speed ? "run" : "idle",
      velocity: { x: -Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed },
    },
    pose: { sit: sit ? 1 : 0, talk: 0, photo: 0 },
  };
}

function dispose(group: Group) {
  group.removeFromParent();
  group.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    if (object instanceof InstancedMesh) object.dispose();
    object.geometry.dispose();
    object.material.map?.dispose();
    object.material.dispose();
  });
}

function exercise(group: Group, chunk: WorldChunk, terrain: TerrainSampler, options: Options) {
  // Different paths around the tower garden, so no passing through the runners.
  const ride = promenade(chunk, "way/591788019"),
    run = promenade(chunk, "way/181368967");
  if (!ride || !run) return;
  const bikes = ["#d3643a", "#118b96", "#e8b431", "#9f3958"].map(cycle);
  const legs = new InstancedMesh(new BoxGeometry(), new MeshLambertMaterial(), bikes.length * 6);
  legs.frustumCulled = false;
  const helper = new Object3D(),
    up = new Vector3(0, 1, 0),
    direction = new Vector3();
  const shorts = new Color("#283c48"),
    skin = new Color("#b37e5e"),
    shoe = new Color("#343c35");
  group.add(...bikes, legs);
  function leg(bike: Group, a: Vector3, b: Vector3, width: number, tint: Color) {
    helper.position.lerpVectors(a, b, 0.5);
    helper.scale.set(width, a.distanceTo(b), width);
    helper.quaternion.setFromUnitVectors(up, direction.subVectors(b, a).normalize());
    helper.updateMatrix();
    legs.setMatrixAt(legs.count, helper.matrix.premultiply(bike.matrix));
    legs.setColorAt(legs.count, tint);
    legs.count++;
  }
  let t = 0;
  return (
    dt: number,
    activity: number,
    vehicles: readonly PracaHazard[],
    agents: PedestrianVisual[],
  ) => {
    t += dt;
    function onPath(p: Vec2, margin: number) {
      const y = terrain.getHeightAt(p.x, p.z);
      if (y === undefined || options.water?.(p.x, p.z)) return;
      const position = { x: p.x, y: y + 0.045, z: p.z };
      return safeFromCars(position, vehicles, margin) ? position : undefined;
    }
    legs.count = 0;
    bikes.forEach((bike, index) => {
      const distance = t * 4.4 + index * ride.length * 0.5;
      const path = ride.sample(distance);
      const p = index < Math.round(bikes.length * activity) ? onPath(path, 1.15) : undefined;
      bike.visible = !!p;
      if (!p) return;
      bike.position.copy(p);
      bike.rotation.y = path.yaw + Math.PI / 2;
      bike.updateMatrix();
      for (const sign of [-1, 1]) {
        const angle = distance * 1.52;
        const pedal = new Vector3(
          -0.1 + sign * Math.sin(angle) * 0.149,
          0.418 + sign * Math.cos(angle) * 0.149,
          sign * 0.138,
        );
        const hip = new Vector3(-0.171, 0.971, sign * 0.115);
        const knee = new Vector3().lerpVectors(hip, pedal, 0.5);
        const offset = Math.sqrt(Math.max(0, 0.388 ** 2 - 0.25 * hip.distanceToSquared(pedal)));
        knee.x += offset;
        knee.y += (pedal.x - hip.x) * offset;
        leg(bike, hip, knee, 0.125, shorts);
        leg(bike, knee, pedal, 0.084, skin);
        leg(bike, pedal, new Vector3(pedal.x + 0.15, pedal.y, pedal.z), 0.075, shoe);
      }
    });
    legs.visible = legs.count > 0;
    legs.instanceMatrix.needsUpdate = true;
    if (legs.instanceColor) legs.instanceColor.needsUpdate = true;
    for (let i = 0; i < Math.round(7 * activity); i++) {
      const path = run.sample(t * 2.83 + (i * run.length * 2) / 7);
      const point = onPath(path, 0.55);
      if (point) agents.push(visitor("runner-" + i, point, path.yaw, 2.83));
    }
  };
}

function build(
  name: Site,
  chunk: WorldChunk,
  terrain: TerrainSampler,
  widths: ReadonlyMap<string, number>,
  options: Options,
) {
  const origin = sites[name],
    group = new Group(),
    obstacles: PedestrianObstacle[] = [];
  const key = "belem-" + name;
  group.name = key;
  const ground = siteGround(chunk, terrain, widths, options.water);
  const at = (x: number, z: number, margin = 0.36) =>
    ground(local(origin, origin.yaw, x, z), margin);
  const colliders = new MeshKit();
  function solid(
    position: Vec3,
    heading: number,
    halfWidth: number,
    halfLength: number,
    height: number,
  ) {
    obstacles.push({ position, heading, halfWidth, halfLength });
    colliders.box(
      position.x,
      position.y + height * 0.5,
      position.z,
      halfWidth,
      height * 0.5,
      halfLength,
      heading,
      "black",
    );
  }
  const waiting: PedestrianVisual[] = [];
  function fixture(mesh: Object3D, p: Vec3, yaw = origin.yaw) {
    mesh.position.copy(p);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  function wait(x: number, z: number, yaw: number, sit = false) {
    const p = at(x, z);
    if (!p) return;
    waiting.push(visitor(name + "-" + waiting.length, p, origin.yaw + yaw, 0, sit));
  }
  let lamps: ReturnType<typeof lanterns> | undefined;
  if (name === "cafe") {
    const wall = at(0, 0.13, 0.025);
    if (!wall || !at(-2.87, 0.14, 0.02) || !at(2.87, 0.14, 0.02)) return;
    fixture(bakery(), wall);
    solid(wall, origin.yaw, 2.83, 0.21, 2.38);
    for (const x of [-1.77, 0.495]) {
      const p = at(x, 1.67, 1.04);
      if (!p) continue;
      fixture(terrace(), p);
      solid(p, origin.yaw, 1.014, 0.29, 0.88);
      for (const side of [-1, 1]) wait(x + side * 0.79, 1.67, (side * Math.PI) / 2, true);
    }
    for (let i = 0; i < 8; i++)
      wait(
        1.95 + i * 0.799,
        1.21 + Math.sin(i * 3.86) * 0.19 + (i > 3 ? 0.28 : 0),
        i === 0 ? 0 : 1.28 + Math.sin(i * 2.63) * 0.23,
      );
  } else if (name === "stop") {
    const p = at(0, 0, 1.04);
    const sign = at(-2.87, 0.03, 0.44);
    if (!p || !sign || !at(2.23, -0.46, 0.38)) return;
    fixture(tramStop(), p);
    solid(p, origin.yaw, 2.21, 0.51, 1.24);
    solid(sign, origin.yaw, 0.118, 0.118, 2.9);
    for (const x of [-1.32, -0.39, 0.87]) wait(x, 0.08, Math.PI, true);
    for (const x of [-2.26, -1.28, 0.792, 1.7]) wait(x, 1.24, Math.PI + x * 0.23);
  } else {
    const lights: Vec3[] = [];
    for (const [x, z, yaw] of [
      [-6858.4, 1712.63, -0.71],
      [-6873.7, 1702.2, -0.44],
      [-6887.4, 1696.04, -0.3],
      [-6903, 1692.1, -0.078],
      [-6917.4, 1692.1, 0.07],
    ] as const) {
      const p = ground({ x, z }, 1.6);
      if (!p) continue;
      fixture(rest(), p, yaw);
      lights.push({ ...local(p, yaw, 1.43, -0.1), y: p.y });
      solid(p, yaw, 1.51, 0.27, 0.87);
    }
    if (lights.length) {
      lamps = lanterns(lights, terrain);
      group.add(lamps);
    }
  }
  if (options.physics && colliders.vertexCount) {
    const geometry = colliders.build();
    options.physics.addStatic(key, [{ geometry, kind: "wall" }]);
    geometry.dispose();
  }
  const sport = name === "shore" ? exercise(group, chunk, terrain, options) : undefined;
  return {
    group,
    chunk,
    obstacles,
    waiting,
    lamps,
    sport,
    clear() {
      if (colliders.vertexCount) options.physics?.removeStatic(key);
      dispose(group);
    },
  };
}

export function createBelemLife(
  scene: Scene,
  streamer: Pick<ChunkStreamer, "loaded">,
  terrain: TerrainSampler,
  clock: GameClock,
  widths: ReadonlyMap<string, number>,
  options: Options = {},
) {
  const active = new Map<Site, NonNullable<ReturnType<typeof build>>>();
  const agents: PedestrianVisual[] = [],
    obstacles: PedestrianObstacle[] = [];
  let refresh = 0;
  return {
    agents: () => agents,
    obstacles,
    visit(visit: (object: Object3D) => void) {
      for (const area of active.values())
        for (const child of area.group.children)
          if (child.visible && child !== area.lamps) child.traverseVisible(visit);
    },
    update(dt: number, focus: Vec2, vehicles: readonly PracaHazard[]) {
      refresh -= dt;
      if (refresh <= 0) {
        refresh = 0.5;
        obstacles.length = 0;
        for (const name of areaNames) {
          const centre = sites[name],
            near = Math.hypot(focus.x - centre.x, focus.z - centre.z) < 205;
          const tile = near ? streamer.loaded.get(chunkIdAt(centre)) : undefined;
          let current = active.get(name);
          if (current && current.chunk !== tile) {
            current.clear();
            active.delete(name);
            current = undefined;
          }
          if (tile && tile.lod === 0 && !current) {
            current = build(name, tile, terrain, widths, options);
            if (current) {
              active.set(name, current);
              scene.add(current.group);
            }
          }
          if (current) obstacles.push(...current.obstacles);
        }
      }
      agents.length = 0;
      if (!active.size) return;
      const { timeOfDay: hour, weather } = clock.state;
      const volume = weatherFootfall(weather) * (options.crowdScale ?? 1);
      for (const [name, site] of active) {
        const open = name === "stop" ? hour >= 5.5 && hour < 24 : hour >= 7 && hour < 21;
        const fraction = open ? volume * (hour < 9 ? 0.77 : hour >= 20 ? 0.45 : 1) : 0;
        if (site.lamps) {
          const strength = Math.min(1, Math.max(0, 6.65 - hour, hour - 20.2));
          site.lamps.visible = strength > 0;
          site.lamps.material.opacity = strength;
        }
        const count = Math.round(site.waiting.length * fraction);
        for (let i = 0; i < count; i++) {
          const actor = site.waiting[i]!;
          if (!safeFromCars(actor.state.position, vehicles)) continue;
          const time = clock.state.elapsedSeconds + i * 2.7;
          // A few commuters check a message, the rest look up the line.
          // Keep seated pairs facing one another and alternate the speaker.
          const phone =
            i % 3 === 1 && (!actor.pose?.sit || name === "stop")
              ? Math.min(1, Math.max(0, 0.6 + 1.8 * Math.sin(time * 0.46)))
              : 0;
          const talk =
            name === "cafe" && (actor.pose?.sit || i === 4)
              ? Math.max(0, Math.sin(time * 1.35)) ** 3
              : 0;
          agents.push({
            state: { ...actor.state, heading: actor.state.heading },
            pose: { sit: actor.pose?.sit ?? 0, talk, photo: 0, phone },
          });
        }
        site.sport?.(dt, hour > 6 && hour < 21 ? volume : 0, vehicles, agents);
      }
    },
  };
}
