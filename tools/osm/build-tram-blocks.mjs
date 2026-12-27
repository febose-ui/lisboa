// Run with Node --experimental-strip-types after rebuilding the Lisbon lines.
import { writeFileSync } from "node:fs";
import { format } from "prettier";
import { polylinePath } from "../../src/transit/lisbon/line-service.ts";
import lines from "../../src/transit/lisbon/lines.json" with { type: "json" };
import { tramBlocks } from "./tram-blocks.ts";

const blocks = tramBlocks(polylinePath(lines.tram28.points), 4.3, 1.12);
const output = "src/transit/lisbon/tram-blocks.json";
writeFileSync(
  output,
  await format(JSON.stringify({ attribution: lines.attribution, blocks }), { filepath: output }),
);
console.log(`Wrote ${blocks.length} shared-track limits for the 28E.`);
