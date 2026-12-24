// Derives LISBOA's real-route transit data from the cached Overpass responses
// in .cache/osm (ODbL, © OpenStreetMap contributors) and writes
// src/transit/lisbon/lines.json:
//
// - Tram 28E: the two mapped route relations (Martim Moniz → Prazeres and
//   back), with every mapped stop in running order and its mapped position.
// - Elevador da Glória: the mapped funicular way.
// - Elevador do Lavra: the mapped 52E funicular way from Largo da Anunciada
//   (lower) to Rua Câmara Pestana (upper), with its two mapped halts.
// - Ferry terminals at Cais do Sodré, Terreiro do Paço, Belém and Cacilhas.
// - Miradouros named in the brief, from their mapped viewpoint nodes.
//
// node tools/osm/build-lisbon-lines.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { geoToLocal } from "../play/geo.mjs";

const CACHE = ".cache/osm";
const elements = [];
for (const file of readdirSync(CACHE)) {
  if (!file.endsWith(".json") || file.endsWith(".meta.json")) continue;
  try {
    const data = JSON.parse(readFileSync(`${CACHE}/${file}`, "utf8"));
    if (Array.isArray(data?.elements)) elements.push(...data.elements);
  } catch {
    // Partial or non-Overpass files are skipped.
  }
}
const byKey = new Map();
for (const e of elements) byKey.set(`${e.type}/${e.id}`, e);

// ---- Tram 28E -----------------------------------------------------------
// The two mapped 28E route relations (OpenStreetMap, ODbL): the run from
// Martim Moniz to Campo de Ourique (Prazeres), relation 6552489, and the run
// back, relation 6552490. Their member ways, in relation order, are the
// running lines; their stop nodes give the mapped stop order and names. The
// stop positions come from the cached `railway=tram_stop` nodes.
const ROUTE_28E = {
  outbound: {
    relation: 6552489,
    ways: [
      460629537, 472014612, 472035824, 761396920, 480380989, 480524534, 480521666, 604984371,
      480521668, 480306593, 460588087, 624996576, 149309275, 183449027,
    ],
    stops: [
      "Martim Moniz",
      "Rua da Palma",
      "Igreja dos Anjos",
      "Rua Maria Andrade",
      "Rua Maria da Fonte",
      "Rua Angelina Vidal",
      "Sapadores",
      "Rua da Graça",
      "Graça",
      "Voz do Operário",
      "Calçada de São Vicente",
      "Rua das Escolas Gerais",
      "Largo das Portas do Sol",
      "Miradouro de Santa Luzia",
      "Limoeiro",
      "Sé",
      "Rua da Conceição",
      "Largo da Academia Nacional das Belas Artes",
      "Rua Vitor Cordon/Rua Serpa Pinto",
      "Chiado",
      "Praça Luís de Camões (Bairro Alto)",
      "Calhariz (Bica)",
      "Santa Catarina",
      "Calçada do Combro",
      "Rua dos Poiais de São Bento",
      "Rua de São Bento/Calçada da Estrela",
      "Calçada da Estrela / Rua Borges Carneiro",
      "Calçada da Estrela / Rua Doutor Teófilo Braga",
      "Estrela (Basílica)",
      "Estrela - Rua Domingos Sequeira",
      "Rua Domingos Sequeira",
      "Rua Saraiva de Carvalho",
      "Igreja do Santo Condestável",
      "Campo de Ourique (Prazeres)",
    ],
  },
  inbound: {
    relation: 6552490,
    ways: [
      28207961, 460588083, 584472929, 480306591, 1148462658, 604984372, 480524534, 480380986,
      761396920, 460629536,
    ],
    stops: [
      "Campo de Ourique (Prazeres)",
      "Igreja do Santo Condestável",
      "Rua Saraiva de Carvalho",
      "Rua Domingos Sequeira",
      "Estrela - Rua Domingos Sequeira",
      "Estrela (Basílica)",
      "Calçada da Estrela / Rua Doutor Teófilo Braga",
      "Calçada da Estrela/Rua Borges Carneiro",
      "Calçada da Estrela",
      "Rua de São Bento / Calçada da Estrela",
      "Rua do Poço dos Negros",
      "Calçada do Combro",
      "Calhariz (Bica)",
      "Praça Luís de Camões",
      "Chiado",
      "Rua Vítor Cordon",
      "Rua Vítor Cordon / Rua Serpa Pinto",
      "Largo da Academia Nacional das Belas Artes",
      "Rua da Conceição",
      "Igreja de Santa Maria Madalena",
      "Sé",
      "Limoeiro",
      "Miradouro de Santa Luzia",
      "Largo das Portas do Sol",
      "Rua das Escolas Gerais",
      "Calçada de São Vicente",
      "Voz do Operário",
      "Graça",
      "Rua da Graça",
      "Sapadores",
      "Rua Angelina Vidal",
      "Rua do Forno do Tijolo",
      "Rua Maria",
      "Rua Maria Andrade",
      "Igreja dos Anjos",
      "Rua da Palma",
      "Martim Moniz",
    ],
  },
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Every cached tram stop node, by mapped name. */
const tramStops = new Map();
let tramWays = 0;
for (const e of byKey.values()) {
  if (e.type === "way" && e.tags?.railway === "tram") tramWays += 1;
  if (e.type !== "node" || e.tags?.railway !== "tram_stop" || !e.tags.name) continue;
  const list = tramStops.get(e.tags.name);
  const point = geoToLocal(e.lat, e.lon);
  if (list) list.push(point);
  else tramStops.set(e.tags.name, [point]);
}

/** One run of the 28E: its mapped ways joined in relation order. */
function relationTrack(run) {
  const points = [];
  for (const id of run.ways) {
    const way = byKey.get(`way/${id}`);
    if (!way?.geometry?.length) throw new Error(`28E: way/${id} missing from the cache`);
    let line = way.geometry.map((g) => geoToLocal(g.lat, g.lon));
    const last = points.at(-1);
    if (last) {
      if (dist(line.at(-1), last) < dist(line[0], last)) line.reverse();
      if (dist(line[0], last) > 1)
        throw new Error(
          `28E: way/${id} stands ${dist(line[0], last).toFixed(1)} m from the way before it`,
        );
      line = line.slice(1);
    }
    points.push(...line);
  }
  const cumulative = [0];
  for (let i = 1; i < points.length; i++)
    cumulative.push(cumulative[i - 1] + dist(points[i - 1], points[i]));
  return { points, cumulative, length: cumulative.at(-1) };
}

/** Nearest point of a run to `p`, and how far off the track it stands. */
function project(track, p) {
  let best = { distance: 0, offset: Infinity };
  for (let i = 1; i < track.points.length; i++) {
    const a = track.points[i - 1];
    const b = track.points[i];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const span = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / span));
    const x = a.x + vx * t;
    const z = a.z + vz * t;
    const offset = Math.hypot(p.x - x, p.z - z);
    if (offset < best.offset)
      best = { distance: track.cumulative[i - 1] + Math.sqrt(span) * t, offset };
  }
  return best;
}

/**
 * Ids that missions, saves and QA scripts already use for these mapped stops.
 * Every other stop takes a slug of its mapped name.
 */
const STOP_IDS = {
  "Campo de Ourique (Prazeres)": "prazeres",
  "Estrela (Basílica)": "estrela",
  "Calçada da Estrela": "sao-bento",
  "Rua dos Poiais de São Bento": "poiais",
  "Calhariz (Bica)": "calhariz",
  "Praça Luís de Camões": "camoes",
  "Praça Luís de Camões (Bairro Alto)": "camoes",
  "Rua da Conceição": "conceicao",
  "Largo das Portas do Sol": "portas-do-sol",
};
const slug = (name) =>
  STOP_IDS[name] ??
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Mapped stop platforms, in the relation's order, laid along one run. */
function stopsOn(track, run) {
  const stops = [];
  let previous = -1;
  for (const name of run.stops) {
    let best;
    for (const platform of tramStops.get(name) ?? []) {
      const q = project(track, platform);
      if (q.offset > 60 || q.distance < previous) continue;
      if (!best || q.offset < best.offset) best = q;
    }
    if (!best)
      throw new Error(`28E: no mapped tram stop named "${name}" on relation ${run.relation}`);
    previous = best.distance;
    stops.push({ id: slug(name), name, distance: +best.distance.toFixed(1) });
  }
  return stops;
}

const runOut = relationTrack(ROUTE_28E.outbound);
const runBack = relationTrack(ROUTE_28E.inbound);
const seamAtMartimMoniz = dist(runBack.points.at(-1), runOut.points[0]);
const seamAtPrazeres = dist(runOut.points.at(-1), runBack.points[0]);
if (seamAtMartimMoniz > 120 || seamAtPrazeres > 120)
  throw new Error("28E: the two runs do not meet at their termini");

// The loop rides back from Prazeres to Martim Moniz and out again, closing at
// Prazeres: the two turning connectors are straight across the termini.
const backPoints = runBack.points;
const outPoints = runOut.points;
const loopPoints = [...backPoints];
const push = (p) => {
  if (dist(loopPoints.at(-1), p) > 0.05) loopPoints.push(p);
};
for (const p of outPoints) push(p);
push(backPoints[0]);
const loopLength = loopPoints.reduce(
  (total, p, i) => (i === 0 ? 0 : total + dist(loopPoints[i - 1], p)),
  0,
);
const eastboundLength = runBack.length;
const outOffset = eastboundLength + seamAtMartimMoniz;
const stations = [
  ...stopsOn(runBack, ROUTE_28E.inbound).map((s, i, all) => ({
    ...s,
    terminal: i === 0 || i === all.length - 1,
  })),
  ...stopsOn(runOut, ROUTE_28E.outbound)
    .slice(1, -1)
    .map((s) => ({ ...s, distance: +(s.distance + outOffset).toFixed(1) })),
];
for (let i = 1; i < stations.length; i++)
  if (stations[i].distance <= stations[i - 1].distance)
    throw new Error(`28E: stations out of order at ${stations[i].name}`);
const length = loopLength;
const waypoints = {
  inbound: `${ROUTE_28E.inbound.relation}: ${runBack.length.toFixed(1)} m`,
  outbound: `${ROUTE_28E.outbound.relation}: ${runOut.length.toFixed(1)} m`,
};

// ---- Glória -------------------------------------------------------------
const gloria = byKey.get("way/1378927509");
if (!gloria) throw new Error("Glória way missing from the cache");
const gloriaPoints = gloria.geometry.map((g) => geoToLocal(g.lat, g.lon));

// ---- Lavra --------------------------------------------------------------
// Two direction tracks are mapped (way/1378960265 from Largo da Anunciada up
// to Rua Câmara Pestana and way/1378960266 the return run). The line rides the
// first; the two halts are the mapped 52E stations, which sit at its ends.
const LAVRA_WAY = "way/1378960265";
const LAVRA_RETURN_WAY = "way/1378960266";
// The map prefixes both names with "Lavra - ", which would repeat the line's name.
const LAVRA_HALTS = [
  { id: "anunciada", name: "Largo da Anunciada", source: "node/2463373209" },
  { id: "camara-pestana", name: "Rua Câmara Pestana", source: "node/364000708" },
];
const lavraWay = byKey.get(LAVRA_WAY);
if (!lavraWay?.geometry) throw new Error(`Lavra way ${LAVRA_WAY} missing from the cache`);
let lavraPoints = lavraWay.geometry.map((g) => geoToLocal(g.lat, g.lon));
const lavraHalts = LAVRA_HALTS.map((halt) => {
  const e = byKey.get(halt.source);
  if (e?.lat === undefined) throw new Error(`Lavra halt ${halt.source} missing from the cache`);
  return { ...halt, ...geoToLocal(e.lat, e.lon) };
});
// The line runs from the lower halt (Largo da Anunciada): reverse if needed.
if (dist(lavraHalts[0], lavraPoints.at(-1)) < dist(lavraHalts[0], lavraPoints[0]))
  lavraPoints = [...lavraPoints].reverse();
const lavraCumulative = [0];
for (let i = 1; i < lavraPoints.length; i++)
  lavraCumulative.push(lavraCumulative[i - 1] + dist(lavraPoints[i - 1], lavraPoints[i]));
const lavraLength = lavraCumulative.at(-1);
const nearestOnLavra = (p) => {
  let best = { distance: 0, offset: Infinity };
  for (let i = 1; i < lavraPoints.length; i++) {
    const a = lavraPoints[i - 1];
    const b = lavraPoints[i];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const span = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / span));
    const x = a.x + vx * t;
    const z = a.z + vz * t;
    const offset = Math.hypot(p.x - x, p.z - z);
    if (offset < best.offset)
      best = { distance: lavraCumulative[i - 1] + Math.sqrt(span) * t, offset };
  }
  return best;
};
const lavraStations = lavraHalts
  .map((halt) => {
    const { distance, offset } = nearestOnLavra(halt);
    if (offset > 12)
      throw new Error(`Lavra halt ${halt.source} is ${offset.toFixed(1)} m off the track`);
    return { id: halt.id, name: halt.name, source: halt.source, distance: +distance.toFixed(1) };
  })
  .sort((a, b) => a.distance - b.distance);
// The two mapped direction tracks lie this far apart: half of that is the
// lateral offset each car runs to the right of the centreline.
const lavraReturn = byKey.get(LAVRA_RETURN_WAY);
let lavraLaneOffset = 1.15;
if (lavraReturn?.geometry) {
  const gaps = lavraReturn.geometry
    .map((g) => nearestOnLavra(geoToLocal(g.lat, g.lon)).offset)
    .sort((a, b) => a - b);
  if (gaps.length) {
    const median = gaps[Math.floor(gaps.length / 2)];
    lavraLaneOffset = Math.max(0.6, Math.min(1.35, Math.round((median / 2) * 20) / 20));
  }
}
const lavraInfo = {
  id: LAVRA_WAY,
  name: lavraWay.tags?.name ?? "Elevador do Lavra",
  officialName: lavraWay.tags?.official_name ?? "Ascensor do Lavra",
  operator: lavraWay.tags?.operator ?? "Carris",
  route: "52E",
  incline: lavraWay.tags?.incline,
  wikidata: lavraWay.tags?.wikidata,
  length: +lavraLength.toFixed(1),
  laneOffset: lavraLaneOffset,
  points: lavraPoints.map((p) => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) })),
  stations: lavraStations,
};

// ---- Ferries and miradouros --------------------------------------------
const point = (key, fallback) => {
  const e = byKey.get(key);
  if (e?.lat !== undefined) return geoToLocal(e.lat, e.lon);
  if (e?.bounds)
    return geoToLocal(
      (e.bounds.minlat + e.bounds.maxlat) / 2,
      (e.bounds.minlon + e.bounds.maxlon) / 2,
    );
  return geoToLocal(...fallback);
};
const terminals = {
  "cais-do-sodre": {
    name: "Cais do Sodré",
    source: "way/39658869",
    ...point("way/39658869", [38.7053, -9.1453]),
  },
  "terreiro-do-paco": {
    name: "Terreiro do Paço",
    source: "way/96320882",
    ...point("way/96320882", [38.7066, -9.1336]),
  },
  belem: { name: "Belém", source: "way/155477750", ...point("way/155477750", [38.6948, -9.2045]) },
  cacilhas: {
    name: "Cacilhas",
    source: "way/39627722",
    ...point("way/39627722", [38.6874, -9.1486]),
  },
};
// Compass bearing of each terrace's open view (degrees clockwise from north).
const miradouros = [
  ["santa-luzia", "Miradouro de Santa Luzia", "node/5446794770", 155],
  ["senhora-do-monte", "Miradouro da Senhora do Monte", "node/14243536001", 205],
  ["sao-pedro-de-alcantara", "Miradouro de São Pedro de Alcântara", "node/419313189", 100],
  ["portas-do-sol", "Miradouro das Portas do Sol", "node/5446794765", 115],
  ["santa-catarina", "Miradouro de Santa Catarina", "node/11265825736", 200],
].map(([id, name, source, bearing]) => ({ id, name, source, bearing, ...point(source) }));

const round = (p) => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) });
const out = {
  attribution:
    "© OpenStreetMap contributors, ODbL 1.0. Derived by tools/osm/build-lisbon-lines.mjs.",
  tram28: {
    id: "tram-28e",
    trackWays: tramWays,
    loop: true,
    length: +length.toFixed(1),
    eastboundLength: +eastboundLength.toFixed(1),
    points: loopPoints.map(round),
    stations,
  },
  gloria: { id: "way/1378927509", points: gloriaPoints.map(round) },
  lavra: lavraInfo,
  terminals: Object.fromEntries(
    Object.entries(terminals).map(([k, v]) => [k, { ...v, ...round(v) }]),
  ),
  miradouros: miradouros.map((m) => ({ ...m, ...round(m) })),
};
writeFileSync("src/transit/lisbon/lines.json", JSON.stringify(out) + "\n");
console.log(
  `28E loop: ${loopPoints.length} points, ${length.toFixed(0)} m (out ${eastboundLength.toFixed(0)} m), ${stations.length} stations`,
);
console.log(`  runs: ${waypoints.inbound}; ${waypoints.outbound}`);
console.log(`  turning gaps: ${seamAtMartimMoniz.toFixed(1)} m, ${seamAtPrazeres.toFixed(1)} m`);
console.log(
  `Glória: ${gloriaPoints.length} points; Lavra: ${lavraInfo.points.length} points, ${lavraInfo.length} m, ${lavraInfo.stations.map((s) => s.name).join(" → ")}, lane ±${lavraInfo.laneOffset} m`,
);
console.log(`Terminals (${Object.keys(terminals).length}) and ${miradouros.length} miradouros`);
