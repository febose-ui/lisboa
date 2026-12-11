// Derives LISBOA's real-route transit data from the cached Overpass responses
// in .cache/osm (ODbL, © OpenStreetMap contributors) and writes
// src/transit/lisbon/lines.json:
//
// - Tram 28E: the shortest path over the mapped tram tracks through the line's
//   real waypoints (Martim Moniz → Graça → Portas do Sol → Sé → Baixa →
//   Chiado → Calhariz → São Bento → Estrela → Prazeres).
// - Elevador da Glória: the mapped funicular way.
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

// ---- Tram graph ---------------------------------------------------------
const nodes = new Map(); // id -> {lat, lon}
const adjacency = new Map(); // id -> [{to, way}]
let tramWays = 0;
for (const e of byKey.values()) {
  if (e.type !== "way" || e.tags?.railway !== "tram" || !e.geometry) continue;
  tramWays++;
  for (let i = 0; i < e.nodes.length; i++) {
    const g = e.geometry[i];
    if (g) nodes.set(e.nodes[i], g);
    if (i === 0) continue;
    const a = e.nodes[i - 1];
    const b = e.nodes[i];
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    // Tracks tagged oneway=yes run in node order only.
    // Running against a oneway track is allowed but costs five times as much,
    // so each direction prefers its own mapped track where one exists.
    adjacency.get(a).push({ to: b, way: e.id, cost: 1 });
    adjacency.get(b).push({ to: a, way: e.id, cost: e.tags.oneway === "yes" ? 5 : 1 });
  }
}
const local = new Map();
const pos = (id) => {
  if (!local.has(id)) {
    const g = nodes.get(id);
    local.set(id, geoToLocal(g.lat, g.lon));
  }
  return local.get(id);
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function dijkstra(from) {
  const d = new Map([[from, 0]]);
  const prev = new Map();
  const done = new Set();
  const open = new Set([from]);
  while (open.size) {
    let u;
    let ud = Infinity;
    for (const id of open)
      if (d.get(id) < ud) {
        ud = d.get(id);
        u = id;
      }
    open.delete(u);
    done.add(u);
    for (const { to: v, cost } of adjacency.get(u) ?? []) {
      if (done.has(v)) continue;
      const nd = ud + dist(pos(u), pos(v)) * cost;
      if (nd < (d.get(v) ?? Infinity)) {
        d.set(v, nd);
        prev.set(v, u);
        open.add(v);
      }
    }
  }
  const pathTo = (to) => {
    const path = [to];
    while (path[0] !== from) path.unshift(prev.get(path[0]));
    return path;
  };
  return { d, pathTo };
}

// Every mapped tram_stop node, by name.
const stopNodes = new Map();
for (const e of byKey.values()) {
  if (e.type !== "node" || e.tags?.railway !== "tram_stop" || !e.tags.name) continue;
  if (!stopNodes.has(e.tags.name)) stopNodes.set(e.tags.name, []);
  stopNodes.get(e.tags.name).push(geoToLocal(e.lat, e.lon));
}
/** Graph nodes within 14 m of any platform of the named stop. */
function candidates(name) {
  const platforms = stopNodes.get(name) ?? [];
  const out = [];
  for (const id of adjacency.keys()) {
    if (platforms.some((p) => dist(pos(id), p) < 14)) out.push(id);
  }
  return out;
}

/** 28E stops in running order, west to east (Prazeres terminus first). */
const STOPS_28E = [
  // Mapped railway=tram_stop nodes (ODbL) for the 28E platforms.
  ["prazeres", "Campo de Ourique (Prazeres)", 38.71425, -9.16951],
  ["estrela", "Estrela (Basílica)", 38.71365, -9.16004],
  ["sao-bento", "Calçada da Estrela", 38.71221, -9.15508],
  ["poiais", "Rua dos Poiais de São Bento", 38.71073, -9.15181],
  ["calhariz", "Calhariz (Bica)", 38.71083, -9.14595],
  ["camoes", "Praça Luís de Camões", 38.71056, -9.1438],
  ["chiado", "Chiado", 38.71041, -9.14208],
  ["conceicao", "Rua da Conceição", 38.70967, -9.13701],
  ["se", "Sé", 38.71002, -9.13423],
  ["portas-do-sol", "Largo das Portas do Sol", 38.71225, -9.13044],
  ["voz-do-operario", "Voz do Operário", 38.715, -9.12876],
  ["graca", "Graça", 38.71725, -9.12978],
  ["martim-moniz", "Martim Moniz", 38.71519, -9.13604],
];

/**
 * Routes one direction over the directed track graph through the named stops,
 * choosing at each stop the platform track that is reachable soonest.
 */
function routeThrough(stops, startNode) {
  let current = startNode;
  let route = [current];
  let length = 0;
  const stations = [{ id: stops[0][0], name: stops[0][1], distance: 0 }];
  const legs = [];
  for (let i = 1; i < stops.length; i++) {
    const [id, name] = stops[i];
    const { d, pathTo } = dijkstra(current);
    let best;
    for (const c of candidates(name)) if (d.has(c) && (!best || d.get(c) < d.get(best))) best = c;
    if (best === undefined) throw new Error(`28E: ${name} unreachable`);
    const straight = dist(pos(current), pos(best));
    legs.push(`${id}:${d.get(best).toFixed(0)}/${straight.toFixed(0)}m`);
    const leg = pathTo(best);
    let legLength = 0;
    for (let k = 1; k < leg.length; k++) legLength += dist(pos(leg[k - 1]), pos(leg[k]));
    legs[legs.length - 1] = `${id}:${legLength.toFixed(0)}/${straight.toFixed(0)}m`;
    route = route.concat(leg.slice(1));
    length += legLength;
    stations.push({ id, name, distance: +length.toFixed(1) });
    current = best;
  }
  return { route, length, stations, legs, end: current };
}

const westEnd = candidates(STOPS_28E[0][1]);
const eastbound = (() => {
  // Try each Prazeres platform node as the start; keep the shortest run.
  let best;
  for (const start of westEnd) {
    try {
      const r = routeThrough(STOPS_28E, start);
      if (!best || r.length < best.length) best = r;
    } catch {
      // That platform does not lead east.
    }
  }
  if (!best) throw new Error("28E eastbound: no route");
  return best;
})();
const westbound = routeThrough([...STOPS_28E].reverse(), eastbound.end);
// Close the loop back to the eastbound start.
{
  const { d, pathTo } = dijkstra(westbound.end);
  const start = eastbound.route[0];
  if (!d.has(start)) throw new Error("28E loop does not close");
  const leg = pathTo(start);
  for (let k = 1; k < leg.length; k++) westbound.length += dist(pos(leg[k - 1]), pos(leg[k]));
  westbound.route = westbound.route.concat(leg.slice(1));
}
const outPoints = eastbound.route.map((id) => pos(id));
const backPoints = westbound.route.map((id) => pos(id));
const length = eastbound.length + westbound.length;
const tramPoints = outPoints.concat(backPoints.slice(1));
const stations = eastbound.stations
  .map((s, i) => ({ ...s, terminal: i === 0 || i === eastbound.stations.length - 1 }))
  .concat(
    westbound.stations.slice(1).map((s, i, all) => ({
      ...s,
      distance: +(s.distance + eastbound.length).toFixed(1),
      terminal: i === all.length - 1,
    })),
  );
// The final westbound station is Prazeres at the loop seam; keep the one at 0.
stations.pop();
const waypoints = { eastbound: eastbound.legs, westbound: westbound.legs };

// ---- Glória -------------------------------------------------------------
const gloria = byKey.get("way/1378927509");
if (!gloria) throw new Error("Glória way missing from the cache");
const gloriaPoints = gloria.geometry.map((g) => geoToLocal(g.lat, g.lon));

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
    eastboundLength: +eastbound.length.toFixed(1),
    points: tramPoints.map(round),
    stations,
  },
  gloria: { id: "way/1378927509", points: gloriaPoints.map(round) },
  terminals: Object.fromEntries(
    Object.entries(terminals).map(([k, v]) => [k, { ...v, ...round(v) }]),
  ),
  miradouros: miradouros.map((m) => ({ ...m, ...round(m) })),
};
writeFileSync("src/transit/lisbon/lines.json", JSON.stringify(out) + "\n");
console.log(
  `28E loop: ${tramPoints.length} points, ${length.toFixed(0)} m (east ${eastbound.length.toFixed(0)} m), ${stations.length} stations`,
);
console.log(`  east legs (route/straight): ${waypoints.eastbound.join(" ")}`);
console.log(`  west legs (route/straight): ${waypoints.westbound.join(" ")}`);
console.log(`Glória: ${gloriaPoints.length} points; terminals and ${miradouros.length} miradouros`);
