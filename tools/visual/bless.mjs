// Bless a capture directory as the new visual baseline:
//   node tools/visual/bless.mjs <candidate-dir> <baseline-dir>
import { cp, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

const [candidate, baseline] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!candidate || !baseline) {
  console.error("Usage: node tools/visual/bless.mjs <candidate-dir> <baseline-dir>");
  process.exit(2);
}
await mkdir(baseline, { recursive: true });
let copied = 0;
for (const name of await readdir(candidate)) {
  if (!name.endsWith(".png") && name !== "capture.json") continue;
  await cp(join(candidate, name), join(baseline, name));
  copied++;
}
console.log(`blessed ${copied} files from ${candidate} into ${baseline}`);
