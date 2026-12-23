// R13.5 evidence: compare the R0 and final camera route runs and tile the
// final 20 s drive strips into one contact sheet per route.
//   node tools/play/camera-routes-report.mjs .cache/camera-routes
// Reads <dir>/r0.json, <dir>/final.json and <dir>/final-<route>-NN.jpg; writes
// docs/perf/r13-camera-routes.json and docs/screenshots/rev/R13/<route>.jpg.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { change } from "./camera-metrics.mjs";

const dir = process.argv[2] ?? ".cache/camera-routes";
const [r0, final] = await Promise.all(
  ["r0", "final"].map(async (label) =>
    JSON.parse(await readFile(join(dir, `${label}.json`), "utf8")),
  ),
);
const TARGETS = { jerkP99Reduction: 0.4, pitchVarianceReduction: 0.3, clipFrames: 0 };
const routes = final.routes.map((after) => {
  const before = r0.routes.find(({ route }) => route === after.route);
  const jerk = change(before.jerkP99, after.jerkP99);
  const pitch = change(before.pitchVarianceDeg2, after.pitchVarianceDeg2);
  return {
    route: after.route,
    label: after.label,
    completed: { r0: before.completed, final: after.completed },
    jerkP99: { r0: before.jerkP99, final: after.jerkP99, change: +jerk.toFixed(3) },
    jerkP50: { r0: before.jerkP50, final: after.jerkP50 },
    pitchVarianceDeg2: {
      r0: before.pitchVarianceDeg2,
      final: after.pitchVarianceDeg2,
      change: +pitch.toFixed(3),
    },
    pitchResidualVarianceDeg2: {
      r0: before.pitchResidualVarianceDeg2,
      final: after.pitchResidualVarianceDeg2,
    },
    clipFrames: { r0: before.clipFrames, final: after.clipFrames },
    blockedFrames: { r0: before.blockedFrames, final: after.blockedFrames },
    meets: {
      clip: after.clipFrames === TARGETS.clipFrames,
      jerk: -jerk >= TARGETS.jerkP99Reduction,
      // The pitch target is set for the descent; other routes report it.
      pitch: -pitch >= TARGETS.pitchVarianceReduction,
    },
  };
});
await writeFile(
  "docs/perf/r13-camera-routes.json",
  JSON.stringify(
    {
      tool: "tools/play/camera-routes.mjs, tools/play/camera-routes-report.mjs",
      r0: {
        commit: r0.commit,
        note: "camera files from 3a1f779^",
        worktreeClean: r0.worktreeClean,
      },
      final: { commit: final.commit, worktreeClean: final.worktreeClean },
      browser: final.browser,
      hardware: final.hardware,
      viewport: final.viewport,
      gfx: final.gfx,
      targets: TARGETS,
      routes,
    },
    null,
    2,
  ) + "\n",
);
await mkdir("docs/screenshots/rev/R13", { recursive: true });
for (const { route } of routes)
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-framerate",
    "1",
    "-i",
    join(dir, `final-${route}-%02d.jpg`),
    "-vf",
    "scale=480:-1,tile=5x2:padding=4",
    "-frames:v",
    "1",
    "-q:v",
    "4",
    `docs/screenshots/rev/R13/${route}.jpg`,
  ]);
console.log(JSON.stringify(routes, null, 1));
