#!/usr/bin/env node
/**
 * Lands the walker and the hatchback on every authored destination and on
 * random streets and spots across the city, without a browser or a clock.
 * It uses the game's own landing code, tiles, graded ground, decks, walls and
 * landmarks, then checks each result against geometry the landing code does
 * not consult: every wall mesh, the water outlines and the road graph.
 *
 *   node tools/play/landing-sweep.mjs [--random 1500] [--seed 7] [--out file.json]
 *
 * Street trees, furniture and traffic are not part of the sweep.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { stops } from "./travel-stops.mjs";

const { values: args } = parseArgs({
  options: {
    world: { type: "string", default: "public/lisbon" },
    random: { type: "string", default: "1500" },
    seed: { type: "string", default: "7" },
    only: { type: "string" },
    out: { type: "string", default: ".cache/play/landing-sweep.json" },
  },
});

const WATER_LEVEL = 0.35;
const TILE = 250;
/** The hatchback's half extents, as in src/vehicles. */
const CAR = { x: 0.84, y: 0.32, z: 1.86 };

let state = Number(args.seed) >>> 0;
function random() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(random() * list.length)];
const tileOf = ({ x, z }) => [Math.floor(x / TILE), Math.floor(z / TILE)];

function inRing({ x, z }, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: { port: 25000 + (process.pid % 20000) } },
  appType: "custom",
});
const load = (path) => server.ssrLoadModule(path);
/** Signs are painted on a canvas. Nothing here looks at them. */
const painter = new Proxy(
  {},
  {
    get: (_, name) =>
      name === "measureText"
        ? () => ({ width: 1 })
        : /Data$/u.test(String(name))
          ? (w = 1, h = 1) => ({ data: new Uint8ClampedArray(4 * w * h), width: w, height: h })
          : () => painter,
    set: () => true,
  },
);
globalThis.document ??= {
  createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => painter }),
};
/** The models are read from the checkout instead of over HTTP. */
globalThis.ProgressEvent ??= class extends Event {};
const RemoteRequest = globalThis.Request;
globalThis.Request = class extends RemoteRequest {
  constructor(url, init) {
    super(new URL(url, "http://checkout"), init);
  }
};
const remoteFetch = globalThis.fetch;
globalThis.fetch = async (request, init) => {
  const { origin, pathname } = new URL(request.url ?? request, "http://checkout");
  return origin === "http://checkout"
    ? new Response(readFileSync(`.${decodeURIComponent(pathname)}`))
    : remoteFetch(request, init);
};
let failed = 0;
try {
  const { Scene, BoxGeometry } = await import("three");
  const { decodeWorldChunk } = await load("/src/world/streaming/binary.ts");
  const { applyRoadworks, parseRoadworks } = await load("/src/world/terrain/roadworks.ts");
  const { createLisbonDetails, prepareLisbonLandmarkChunk, scenicStarts } = await load(
    "/src/stubs/lisbon-landmarks.ts",
  );
  const { createLisbonLandmarkSet, prepareLandmarkChunk } = await load(
    "/src/world/landmarks/lisbon/registry.ts",
  );
  const { createTerrainSampler } = await load("/src/world/terrain/index.ts");
  const { buildRoadMeshes, createRoadMaterials } = await load("/src/world/roads/index.ts");
  const { buildChunkBuildings, createBuildingMassingMaterial } = await load(
    "/src/world/buildings/index.ts",
  );
  const { createStreetPhysics } = await load("/src/stubs/lisbon-motion.ts");
  const { initRapier } = await load("/src/vehicles/test-support.ts");
  const { groundLanding, travelLanding = groundLanding } = await load(
    "/src/game/ground-landing.ts",
  );
  const { stuckInBuilding } = await load("/src/game/placement.ts");
  const { LISBON_STORY, AZULEJO_TILES } = await load("/src/gameplay/lisbon-story.ts");
  const { LISBON_JOBS, HIRE_RANKS } = await load("/src/gameplay/lisbon-jobs.ts");
  const { PHOTOS } = await load("/src/gameplay/neighbourhood.ts");
  const { POLICE_STATIONS, HOSPITALS } = await load("/src/gameplay/consequences.ts");
  const { GARAGE_SITES } = await load("/src/stubs/lisbon-garages.ts");
  const { PLACE_SITES } = await load("/src/stubs/lisbon-interiors.ts");
  const { DISTRICTS } = await load("/src/world/districts.ts");
  const { COLUMN_MONUMENTS } = await load("/src/stubs/lisbon-columns.ts");
  const { LANDMARK_ANCHORS } = await load("/src/world/landmarks/index.ts");
  const footprints = await load("/src/world/landmarks/lisbon/footprint-models.ts");
  const monuments = await load("/src/world/landmarks/lisbon/monuments.ts");
  const lines = JSON.parse(readFileSync("src/transit/lisbon/lines.json", "utf8"));

  const read = (name) => readFileSync(join(args.world, name));
  const manifest = JSON.parse(read("manifest.json"));
  const metadata = JSON.parse(read("road-metadata.json"));
  const graph = JSON.parse(read("road-graph.json"));
  const roadworks = existsSync(join(args.world, "roadworks.bin"))
    ? await parseRoadworks(new Uint8Array(read("roadworks.bin")))
    : undefined;
  const entries = new Map(manifest.chunks.map((entry) => [entry.id, entry]));
  const mappedWidths = new Map(metadata.mappedWidths);
  const gradeCheckedElevatedWays = new Set(metadata.gradeCheckedElevatedWays);
  const almada = manifest.sources.some(({ name }) => name === "OpenStreetMap Almada");

  // --- Destinations ---------------------------------------------------------------------------
  const destinations = [];
  const add = (kind, name, p, rest = {}) => {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.z))
      destinations.push({ kind, name, x: p.x, z: p.z, heading: 0, ...rest });
  };
  for (const [name, x, z] of stops) add("travel stop", name, { x, z });
  for (const { mission } of [...LISBON_STORY, ...LISBON_JOBS])
    for (const objective of mission.objectives)
      add("mission", `${mission.id}/${objective.id}`, objective.position, {
        height: objective.position.y || undefined,
      });
  for (const tile of AZULEJO_TILES) add("azulejo", tile.id, tile.position);
  for (const rank of HIRE_RANKS) add("hire rank", rank.id, rank.anchor);
  for (const photo of PHOTOS) add("photo", photo.name, photo);
  for (const site of [...POLICE_STATIONS, ...HOSPITALS]) add("facility", site.name, site.position);
  for (const site of [...GARAGE_SITES, ...PLACE_SITES]) add("place", site.id, site.anchor);
  for (const district of DISTRICTS) add("district", district.name, district.centre);
  for (const [name, { position, heading }] of Object.entries(scenicStarts))
    add("scenic start", name, position, { heading });
  for (const [id, terminal] of Object.entries(lines.terminals)) add("ferry", id, terminal);
  for (const site of lines.miradouros) add("miradouro", site.id, site);
  for (const site of COLUMN_MONUMENTS) add("landmark", site.name, site.centre);
  for (const site of LANDMARK_ANCHORS) add("landmark", site.id ?? site.osmId, site.centre);
  for (const [name, p] of Object.entries({
    castelo: footprints.CASTLE_CENTRE,
    jeronimos: footprints.JERONIMOS_CENTRE,
    praca: footprints.PRACA_CENTRE,
    "cristo-rei": monuments.CRISTO_REI,
    padrao: monuments.PADRAO,
    "santa-justa": monuments.SANTA_JUSTA,
  }))
    add("landmark", name, p);
  lines.tram28.points.forEach((p, i) => i % 40 === 0 && add("tram 28E", `${i}`, p));

  // Waypoints come from graph nodes, so a random node is a trip a player can pick.
  // The map offers the same streets as `withMotorRouting`.
  const inWorld = (p) => entries.has(tileOf(p).join());
  const restricted = new Set(metadata.restrictedWays);
  const wayOf = (id) => /^(?:ramp:)?(way\/\d+)/u.exec(id)?.[1];
  const solid = new Set(metadata.gradeCheckedElevatedWays);
  const usable = graph.edges.filter(
    (edge) =>
      edge.lanes > 0 &&
      !["pedestrian", "path"].includes(edge.class) &&
      !restricted.has(wayOf(edge.id)) &&
      !edge.tunnel &&
      ((!edge.bridge && !edge.id.startsWith("ramp:")) || solid.has(wayOf(edge.id))) &&
      inWorld(edge.points[0]),
  );
  const count = Number(args.random);
  const node = (edge) => {
    const [a, b] = edge.points;
    return { ...a, heading: Math.atan2(a.x - b.x, a.z - b.z) };
  };
  const label = (edge) =>
    `${edge.name ?? edge.class} ${edge.id}${edge.bridge ? " bridge" : ""}${edge.tunnel ? " tunnel" : ""}`;
  for (let i = 0; i < count; i++) {
    const edge = pick(usable);
    const p = node(edge);
    add("street", label(edge), p, { heading: p.heading, edge });
  }
  const elevated = usable.filter((edge) => edge.bridge || edge.layer > 0);
  for (let i = 0; i < count / 5; i++) {
    const edge = pick(elevated);
    const p = node(edge);
    add("bridge", label(edge), p, { heading: p.heading, edge });
  }
  const chunks = manifest.chunks;
  for (let i = 0; i < count / 3; i++) {
    const { bounds: b } = pick(chunks);
    add("anywhere", `${i}`, {
      x: b.minX + random() * (b.maxX - b.minX),
      z: b.minZ + random() * (b.maxZ - b.minZ),
    });
  }

  // --- A city without a renderer --------------------------------------------------------------
  const rapier = await initRapier();
  const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const contacts = createStreetPhysics(rapier, physics);
  const loaded = new Map();
  const terrain = createTerrainSampler(loaded);
  const streamer = { loaded, getHeightAt: terrain.getHeightAt, raycastGround: () => undefined };
  const scene = new Scene();
  const landmarks = createLisbonLandmarkSet(scene, terrain, streamer, contacts, { almada });
  const details = createLisbonDetails(scene, terrain, streamer, false, false);
  const materials = createRoadMaterials();
  const massing = createBuildingMassingMaterial();
  const { loadSculpts } = await load("/src/world/landmarks/lisbon/sculpts.ts");
  for (const model of [
    "arch",
    "bridge",
    "castle",
    "columns",
    "cristo-rei",
    "fittings",
    "harbour",
    "jeronimos",
    "padrao",
    "santa-justa",
  ])
    if (!(await loadSculpts(model))) throw new Error(`Could not read the ${model} model`);
  const speck = new BoxGeometry(0.01, 0.01, 0.01).translate(0, -500, 0);

  function stream(focus) {
    const [column, row] = tileOf(focus);
    const wanted = new Set();
    for (let c = column - 1; c <= column + 1; c++)
      for (let r = row - 1; r <= row + 1; r++)
        if (entries.has(`${c},${r}`)) wanted.add(`${c},${r}`);
    for (const id of [...loaded.keys()]) {
      if (wanted.has(id)) continue;
      loaded.delete(id);
      contacts.remove(id);
      details.detach(id);
    }
    const fresh = [...wanted].filter((id) => !loaded.has(id));
    for (const id of fresh) {
      const asset = entries.get(id).lods.find((lod) => lod);
      const chunk = prepareLisbonLandmarkChunk(decodeWorldChunk(new Uint8Array(read(asset.url))));
      loaded.set(id, prepareLandmarkChunk(roadworks ? applyRoadworks(chunk, roadworks) : chunk));
    }
    for (const id of fresh) {
      const chunk = loaded.get(id);
      const roads = chunk.roads.length
        ? buildRoadMeshes(chunk, {
            terrain,
            markings: false,
            kerbs: false,
            useSerializedBridgeProfile: true,
            gradeCheckedElevatedWays,
            mappedWidths,
            sampleStep: 6,
            materials,
          })
        : undefined;
      const buildings = chunk.buildings.length
        ? buildChunkBuildings(chunk, massing, { sampler: terrain, skipSeamWalls: false })
        : undefined;
      contacts.add(
        id,
        speck,
        36,
        buildings?.geometry,
        details.attach(chunk),
        roads?.elevatedDriveSurface,
      );
      roads?.dispose();
      buildings?.geometry.dispose();
    }
  }
  const runtime = {
    streamer,
    terrain,
    contacts,
    landmarks,
    world: {
      environment: { state: { waterLevel: WATER_LEVEL } },
      details,
      visitStreetProps: () => {},
    },
    play: { motor: { spec: { halfExtents: CAR } } },
  };

  // --- Checks ---------------------------------------------------------------------------------
  function inWater(p) {
    for (const { bounds: b, water } of loaded.values()) {
      if (p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ) continue;
      for (const { footprint } of water)
        if (inRing(p, footprint.outer) && !footprint.holes.some((hole) => inRing(p, hole)))
          return true;
    }
    return false;
  }
  /** Collision meshes are hollow: inside one, every way out but down meets it. */
  const waysOut = [
    { x: 1, y: 0.01, z: 0.02 },
    { x: -1, y: 0.01, z: 0.02 },
    { x: 0.02, y: 0.01, z: 1 },
    { x: 0.02, y: 0.01, z: -1 },
    { x: 0.01, y: 1, z: 0.02 },
  ];
  const shutIn = (collider, centre) =>
    waysOut.every((way) => collider.castRay(new rapier.Ray(centre, way), 12, false) >= 0);
  function insideWall(position, heading, vehicle) {
    const half = vehicle ? { x: CAR.x, y: 0.35, z: CAR.z } : { x: 0.25, y: 0.55, z: 0.25 };
    const shape = new rapier.Cuboid(half.x, half.y, half.z);
    const centre = { x: position.x, y: position.y + 0.55 + half.y, z: position.z };
    const rotation = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
    let hit = false;
    physics.forEachCollider((collider) => {
      if (
        !hit &&
        !contacts.isDeck(collider.handle) &&
        (collider.intersectsShape(shape, centre, rotation) || shutIn(collider, centre))
      )
        hit = true;
    });
    return hit;
  }
  /** The published graph predates the graded ground, so ask the streamed street. */
  function gradedHeight({ x, z, edge, height }) {
    if (!edge) return height;
    if (edge.tunnel) return undefined;
    for (const { roads } of loaded.values())
      for (const road of roads)
        if (road.id === edge.id)
          for (const p of road.points) if (Math.hypot(p.x - x, p.z - z) < 0.5) return p.y;
    return undefined;
  }
  function problems(target, landing, vehicle, travelled) {
    const found = [];
    const { position: p, heading } = landing;
    const ground = terrain.getHeightAt(p.x, p.z);
    if (ground === undefined) return ["no ground"];
    const deck = contacts.deckSupport(p.x, p.z, p.y + 0.1, 0.6);
    if (p.y < ground - 0.15 && !deck) found.push("under the ground");
    if (p.y > ground + 0.3 && !deck) found.push("in the air");
    if (p.y < WATER_LEVEL && inWater(p)) found.push("in water");
    if (insideWall(p, heading, vehicle)) found.push("in a wall");
    if (p.y < ground + 4 && stuckInBuilding(loaded.values(), p)) found.push("inside a building");
    const away = Math.hypot(p.x - target.x, p.z - target.z);
    const height = travelled ? gradedHeight(target) : undefined;
    if (height !== undefined && away < 12 && Math.abs(p.y - height) > 4)
      found.push(
        contacts.deckSupport(p.x, p.z, height + 1, 2)
          ? `wrong level by ${(p.y - height).toFixed(1)} m`
          : `under a bridge without a solid deck by ${(height - p.y).toFixed(1)} m`,
      );
    return found;
  }

  const order = destinations
    .filter(({ kind, name }) => !args.only || `${kind} ${name}`.includes(args.only))
    .map((target) => ({ target, tile: tileOf(target) }))
    .sort(({ tile: [a, b] }, { tile: [c, d] }) => a - c || (a % 2 ? d - b : b - d));
  const summary = {};
  const failures = [];
  const detours = [];
  const started = Date.now();
  for (const { target } of order) {
    stream(target);
    for (const mode of ["foot", "car"]) {
      const vehicle = mode === "car";
      const row = (summary[target.kind] ??= { trips: 0, failed: 0, refused: 0, over40m: 0 });
      row.trips++;
      const travelled = ["street", "bridge", "mission"].includes(target.kind);
      const landing = (travelled ? travelLanding : groundLanding)(
        runtime,
        { x: target.x, z: target.z },
        target.heading,
        vehicle,
      );
      const where = { ...target, edge: undefined, mode };
      if (!landing) {
        row.refused++;
        // Nobody can stand in the middle of the river.
        if (inWater(target)) continue;
        failures.push({ ...where, problems: ["refused"] });
        continue;
      }
      const away = Math.hypot(landing.position.x - target.x, landing.position.z - target.z);
      if (away > 40) {
        row.over40m++;
        detours.push({ ...where, away: +away.toFixed(1) });
      }
      const found = problems(target, landing, vehicle, travelled);
      if (!found.length) continue;
      row.failed++;
      failures.push({
        ...where,
        problems: found,
        landed: landing.position,
        away: +away.toFixed(1),
      });
    }
  }
  const tally = {};
  for (const { problems: list } of failures)
    for (const problem of list) {
      const key = problem.replace(/ by .*/u, "");
      tally[key] = (tally[key] ?? 0) + 1;
    }
  failed = failures.length;
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, JSON.stringify({ args, summary, tally, failures, detours }, null, 1));
  console.table(summary);
  console.log(
    tally,
    `${order.length * 2} landings in ${((Date.now() - started) / 1000).toFixed(0)} s`,
  );
  for (const f of failures.slice(0, 40))
    console.log(
      `${f.kind} · ${f.name} · ${f.mode} (${f.x.toFixed(1)}, ${f.z.toFixed(1)}): ${f.problems.join(", ")}`,
    );
} finally {
  await server.close();
}
if (failed) process.exitCode = 1;
