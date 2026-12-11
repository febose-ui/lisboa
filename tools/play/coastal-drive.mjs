import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { finished } from "node:stream/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5183";
const output = process.argv[2] ?? ".cache/play/g4";
const video = process.argv.includes("--video");
const speed = Number(process.env.LISBOA_DRIVE_SPEED ?? 16);
const start = { x: -44, z: 104 };
const goal = { x: -5925, z: 1160 };
const raw = JSON.parse(await readFile("public/lisbon/road-graph.json", "utf8"));
const metadata = JSON.parse(await readFile("public/lisbon/road-metadata.json", "utf8"));
const restricted = new Set(metadata.restrictedWays);
const checkedDecks = new Set(metadata.gradeCheckedElevatedWays);
const edges = raw.edges.filter((edge) => {
  const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
  return (
    edge.lanes > 0 &&
    !edge.tunnel &&
    edge.class !== "pedestrian" &&
    edge.class !== "path" &&
    !restricted.has(way) &&
    (!edge.bridge || checkedDecks.has(way)) &&
    edge.points.some(({ x, z }) => x > -6390 && x < 90 && z > -175 && z < 1500)
  );
});
const ids = new Set(edges.flatMap(({ from, to }) => [from, to]));
const data = {
  edges,
  nodes: raw.nodes.filter(({ id }) => ids.has(id)),
  junctions: [],
  trafficLights: [],
};
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const samples = [];
const errors = [];
let path;
let streetNames;
let renderer;
let recording;
let page;
try {
  page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${origin}/?world=lisbon&gfx=fast`);
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  renderer = await page.evaluate(() => {
    const gl = document.querySelector("#game canvas").getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return extension
      ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
  });
  const route = await page.evaluate(
    async ({ data, start, goal }) => {
      const { createRoadGraph } = await import("/src/world/roads/graph.ts");
      const { planRoute } = await import("/src/ui/route.ts");
      const graph = createRoadGraph(data);
      const route = planRoute(graph, start, goal);
      const streets = [
        ...new Set(route.edgeIds.map((id) => graph.edges.get(id)?.name).filter(Boolean)),
      ];
      return { status: route.status, points: route.points, streets, distance: route.distanceM };
    },
    { data, start, goal },
  );
  assert.equal(route.status, "ok");
  assert(
    route.distance > 5700 && route.distance < 7000,
    `Unexpected route length ${route.distance}`,
  );
  path = route.points;
  streetNames = route.streets;
  const finish = path.at(-1);
  const [a, b] = path;
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const offset = Number(process.env.LISBOA_DRIVE_OFFSET ?? 1.2);
  const entry = {
    x: a.x - ((b.z - a.z) * offset) / length,
    z: a.z + ((b.x - a.x) * offset) / length,
    heading: Math.atan2(a.x - b.x, a.z - b.z),
  };
  console.log(`${renderer}\n${route.distance.toFixed(1)} m · ${streetNames.join(" → ")}`);
  await page.evaluate(
    ({ x, z, heading }) => window.__lisboaQA.teleport(x, z, heading, true),
    entry,
  );
  const canvas = page.locator("#game canvas").first();
  await canvas.screenshot({ path: join(output, "baixa.png") });
  if (video) {
    recording = createWriteStream(join(output, "baixa-belem.webm"));
    await page.exposeFunction(
      "writeCoastalClip",
      (bytes) =>
        new Promise((resolve, reject) => {
          recording.write(Buffer.from(bytes, "base64"), (error) =>
            error ? reject(error) : resolve(),
          );
        }),
    );
    await canvas.evaluate((element) => {
      const feed = element.captureStream(20);
      const recorder = new MediaRecorder(feed, {
        mimeType: "video/webm;codecs=vp8",
        videoBitsPerSecond: 1_800_000,
      });
      let written = Promise.resolve();
      recorder.ondataavailable = ({ data }) => {
        written = written.then(async () => {
          if (data.size === 0) return;
          const bytes = new Uint8Array(await data.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 8192)
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          await window.writeCoastalClip(btoa(binary));
        });
      };
      window.stopCoastalClip = () =>
        new Promise((resolve, reject) => {
          recorder.onstop = () => {
            for (const track of feed.getTracks()) track.stop();
            written.then(resolve, reject);
          };
          recorder.stop();
        });
      recorder.start(1500);
    });
  }
  await page.evaluate(
    ({ path, speed, offset }) => window.__lisboaQA.autopilot(path, speed, offset),
    { path, speed, offset },
  );
  const startTime = performance.now();
  let latestProgress = startTime;
  let bestIndex = 0;
  let crossedAlcantara = false;
  for (;;) {
    const sample = await page.evaluate(() => {
      const qa = window.__lisboaQA;
      const car = qa.car;
      return {
        ...car,
        ground: qa.height(car.x, car.z),
        index: qa.autopilotIndex,
        recoveries: qa.recoveries,
        mode: document.querySelector("#game").dataset.mode,
      };
    });
    const elapsed = performance.now() - startTime;
    samples.push({ seconds: +(elapsed / 1000).toFixed(2), ...sample });
    assert.equal(sample.mode, "vehicle");
    assert.equal(sample.recoveries, 0, "The fall-through watchdog moved the car");
    assert(
      sample.ground !== undefined && sample.y > sample.ground - 0.6,
      "Lost the ground under the car",
    );
    assert(sample.integrity > 0, "The car was wrecked");
    if (sample.index > bestIndex) {
      bestIndex = sample.index;
      latestProgress = performance.now();
    }
    if (!crossedAlcantara && sample.x < -3200) {
      await canvas.screenshot({ path: join(output, "alcantara.png") });
      crossedAlcantara = true;
    }
    if (samples.length % 50 === 1)
      console.log(
        `${(elapsed / 1000).toFixed(0)}s · ${sample.index}/${path.length} · (${sample.x}, ${sample.z}) · ${sample.speed} m/s · ${sample.contacts} tyres`,
      );
    if (
      sample.index >= path.length - 2 &&
      Math.hypot(sample.x - finish.x, sample.z - finish.z) < 24
    )
      break;
    assert(performance.now() - latestProgress < 20_000, "Car made no progress for 20 seconds");
    assert(elapsed < 780_000, "Coastal drive timed out");
    await page.waitForTimeout(330);
  }
  await canvas.screenshot({ path: join(output, "belem.png") });
  assert.deepEqual(errors, []);
  console.log(`Arrived in Belém with zero recoveries across ${samples.length} samples`);
} finally {
  try {
    if (recording) {
      await page.evaluate(() => window.stopCoastalClip?.());
      recording.end();
      await finished(recording);
    }
  } finally {
    await browser.close();
    await writeFile(
      join(output, "coastal-drive.json"),
      JSON.stringify({ renderer, streetNames, path, samples, errors }, null, 2),
    );
  }
}
