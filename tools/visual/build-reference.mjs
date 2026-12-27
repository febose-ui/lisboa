// Rebuild the original renderer inside this worktree without checking out
// another branch. Only frozen capture controls are backported.
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { build } from "vite";
const revision = "5a7779a";
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const paths = new Set(git("ls-tree", "-r", "--name-only", revision, "src").trim().split("\n"));
const overrides = {
  "src/main.ts": [
    ["transit.update(frameSeconds,", "transit.update(play.qaFrozen ? 0 : frameSeconds,"],
  ],
  "src/game/qa.ts": [
    ["  const qaHost =", "  let markers; const qaHost ="],
    [
      "weather?.setMode(mode);",
      "weather?.setMode(mode); if(play.qaFrozen) world.environment?.settleSurface(clock.state);",
    ],
    [
      "play.cameraOverride = undefined;",
      "if(markers) {markers.object.layers.mask=markers.mask;markers=undefined;} play.cameraOverride=undefined;",
    ],
    [
      "play.cameraOverride = { eye, look };",
      'const object=scene.getObjectByName("job-markers"); if(object && !markers){markers={object,mask:object.layers.mask};object.layers.disableAll();} play.cameraOverride = { eye, look };',
    ],
  ],
  "src/world/env/environment.ts": [
    [
      "  setWetness(value: number)",
      "  settleSurface(clock: ClockState){this.wetness=resolveWeather(clock.weather,0,Infinity).wetness;}\n  setWetness(value: number)",
    ],
  ],
  "src/transit/lisbon/index.ts": [
    ["performance.now() / 1300", "240 / 1.3"],
    ["(wakeAssets.foam.offset.y - seconds * 0.86) % 1", "(-240 * 0.86) % 1"],
  ],
  "src/stubs/lisbon-grass.ts": [["performance.now() * 0.0014", "240 * 1.4"]],
};
const changed = new Set(git("diff", "--name-only", revision, "--", "src").trim().split("\n"));
await build({
  build: { outDir: ".cache/reference-build" },
  plugins: [
    {
      name: "lisboa-original-visual-reference",
      enforce: "pre",
      load(id) {
        const path = relative(process.cwd(), id.split("?")[0]);
        if (!path.startsWith("src/") || !/\.(ts|css)$/.test(path)) return null;
        if (!paths.has(path)) throw Error("Reference requested a later module " + path);
        if (!changed.has(path) && !overrides[path]) return null;
        let source = git("show", revision + ":" + path);
        for (const [from, to] of overrides[path] ?? []) {
          if (!source.includes(from)) throw Error("Missing QA anchor in " + path + " " + from);
          source = source.replace(from, to);
        }
        return source;
      },
    },
  ],
});
