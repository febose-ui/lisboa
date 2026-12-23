// CLI: node tools/play/geo.mjs lat,lon [lat,lon...] → game x,z (mirrors src/world/geo.ts)
const A = 6378137,
  F = 1 / 298.257223563,
  E2 = F * (2 - F),
  EP2 = E2 / (1 - E2),
  K0 = 0.9996;
const DEG = Math.PI / 180,
  CM = -9 * DEG;
const ORIGIN = { e: 488132.60158269166, n: 4284340.070580035 };
const arc = (p) =>
  A *
  ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p -
    ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p) +
    ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) -
    ((35 * E2 ** 3) / 3072) * Math.sin(6 * p));
export function geoToLocal(lat, lon) {
  const p = lat * DEG,
    s = Math.sin(p),
    c0 = Math.cos(p),
    tn = Math.tan(p);
  const n = A / Math.sqrt(1 - E2 * s * s),
    t = tn * tn,
    c = EP2 * c0 * c0,
    a = (lon * DEG - CM) * c0;
  const e =
    500000 +
    K0 *
      n *
      (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120);
  const no =
    K0 *
    (arc(p) +
      n *
        tn *
        (a ** 2 / 2 +
          ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720));
  return { x: e - ORIGIN.e, z: ORIGIN.n - no };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const arg of process.argv.slice(2)) {
    const [name, coords] = arg.includes("=") ? arg.split("=") : ["", arg];
    const [lat, lon] = coords.split(",").map(Number);
    const p = geoToLocal(lat, lon);
    console.log(name, p.x.toFixed(1), p.z.toFixed(1));
  }
}
