// Rebuild the Blender-authored meshes in src/art:
//   node tools/blender/build.mjs [asset ...] [--preview]
// Set BLENDER when the executable is not on PATH. Previews go to .cache/art.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../..", import.meta.url));
const preview = process.argv.includes("--preview");
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const assets = readdirSync(here)
  .filter((name) => name.endsWith(".py") && !["kit.py", "coachwork.py"].includes(name))
  .map((name) => name.slice(0, -3))
  .filter((name) => !wanted.length || wanted.includes(name));
if (!assets.length) throw new Error(`No Blender asset matches ${wanted.join(", ")}`);
mkdirSync(`${root}src/art`, { recursive: true });
mkdirSync(`${root}.cache/art`, { recursive: true });
for (const asset of assets) {
  const run = spawnSync(
    process.env.BLENDER ?? "blender",
    [
      "--background",
      "--factory-startup",
      "--python-exit-code",
      "1",
      "--python-expr",
      `import sys; sys.dont_write_bytecode = True; sys.path.insert(0, ${JSON.stringify(here)})`,
      "--python",
      `${here}${asset}.py`,
      "--",
      `${root}src/art/${asset}.json`,
      preview ? `${root}.cache/art/${asset}` : "-",
    ],
    { encoding: "utf8", maxBuffer: 1 << 26 },
  );
  const log = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`${asset} failed\n${log.slice(-4000)}`);
  console.log(asset);
  console.log(
    log
      .split("\n")
      .filter((line) => /^( {2}[\w-]+:|EXPORT)/.test(line))
      .join("\n"),
  );
}
