// Fixed-pose C13 comparisons and repeated streaming loops. All instrumentation
// is injected into the benchmark tab only. No driver memory API is assumed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const out = process.argv[2] ?? ".cache/play/laptop";
const minutes = Number(process.env.LISBOA_MINUTES ?? 0);
const slowdown = Number(process.env.LISBOA_CPU ?? 1);
assert.ok(Number.isFinite(minutes) && minutes >= 0);
assert.ok(Number.isFinite(slowdown) && slowdown >= 1);
const ratio = slowdown > 1 ? 0.75 : 1;
const gfx = process.env.LISBOA_GFX ?? "balanced";
const spots = [
  ["praca", -11, 34, 0.135],
  ["baixa", -128, -296, -2.85],
  ["alfama", 533, -524, 2.15],
  ["belem", -6845, 1686, 2.45],
];

// Three uses texStorage2D for its immutable textures. Count allocations
// minus explicit deletions without keeping the objects alive. This excludes
// driver copies, back buffers, compression, JS canvases and cube maps.
function monitor() {
  const proto = WebGL2RenderingContext.prototype;
  const counts = { buffers: 0, textures: 0, programs: 0, bufferBytes: 0, textureBytes: 0 };
  const sizes = new WeakMap();
  const after = (method, fn) => {
    const original = proto[method];
    proto[method] = function (...args) {
      const result = original.apply(this, args);
      fn(this, result, ...args);
      return result;
    };
  };
  for (const [kind, key, bytes] of [
    ["Buffer", "buffers", "bufferBytes"],
    ["Texture", "textures", "textureBytes"],
    ["Program", "programs"],
  ]) {
    after("create" + kind, (_, object) => {
      if (object) {
        counts[key]++;
        sizes.set(object, 0);
      }
    });
    after("delete" + kind, (_, result, object) => {
      if (!sizes.has(object)) return;
      counts[key]--;
      if (bytes) counts[bytes] -= sizes.get(object);
      sizes.delete(object);
    });
  }
  function allocate(object, key, size) {
    if (!sizes.has(object)) return;
    counts[key] += size - sizes.get(object);
    sizes.set(object, size);
  }
  after("bufferData", (gl, _, target, data, usage, offset = 0, length) => {
    if (target !== gl.ARRAY_BUFFER && target !== gl.ELEMENT_ARRAY_BUFFER) return;
    const object = gl.getParameter(
      target === gl.ARRAY_BUFFER ? gl.ARRAY_BUFFER_BINDING : gl.ELEMENT_ARRAY_BUFFER_BINDING,
    );
    const stride = data?.BYTES_PER_ELEMENT ?? 1;
    allocate(
      object,
      "bufferBytes",
      typeof data === "number"
        ? data
        : length
          ? length * stride
          : (data?.byteLength ?? 0) - offset * stride,
    );
  });
  function texture(gl, target, levels, format, width, height) {
    if (target !== gl.TEXTURE_2D) return;
    const object = gl.getParameter(gl.TEXTURE_BINDING_2D);
    const bpp =
      format === gl.RGBA16F
        ? 8
        : format === gl.RGBA32F
          ? 16
          : format === gl.R8
            ? 1
            : [gl.RG8, gl.R16F, gl.DEPTH_COMPONENT16].includes(format)
              ? 2
              : format === gl.RGB8
                ? 3
                : 4;
    let bytes = 0;
    for (let i = 0; i < levels; i++)
      bytes += Math.max(1, width >> i) * Math.max(1, height >> i) * bpp;
    allocate(object, "textureBytes", bytes);
  }
  after("texStorage2D", (gl, _, ...args) => texture(gl, ...args));
  after("texImage2D", (gl, _, target, level, format, width, height, border, type) => {
    if (level === 0 && type !== undefined) texture(gl, target, 1, format, width, height);
  });
  window.resourceCounts = counts;
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: [
    "--use-angle=metal",
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--enable-precise-memory-info",
  ],
});
const report = { minutes, slowdown, ratio, gfx, errors: [], rows: [] };
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: ratio,
  });
  page.setDefaultTimeout(120000);
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") report.errors.push(message.text());
  });
  const session = await page.context().newCDPSession(page);
  await page.addInitScript(monitor);
  await page.goto(`${origin}/?world=lisbon&qa=1&hour=15${gfx === "auto" ? "" : "&gfx=" + gfx}`);
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  if (slowdown > 1) await session.send("Emulation.setCPUThrottlingRate", { rate: slowdown });
  const start = Date.now();
  // Compare identical loaded areas across several complete circuits.
  const laps = minutes ? Math.max(2, Math.ceil(minutes / 5)) : 1;
  for (let lap = 0; lap < laps; lap++)
    for (const [name, x, z, h] of spots) {
      await page.evaluate(
        async ([x, z, h]) => {
          const qa = window.__lisboaQA;
          qa.setHour(15);
          await qa.teleport(x, z, h, true);
        },
        [x, z, h],
      );
      await page.waitForTimeout(3000);
      if (minutes) {
        const deadline =
          start + (minutes * 60000 * (report.rows.length + 1)) / (laps * spots.length);
        await page.waitForTimeout(Math.max(0, deadline - Date.now() - 4500));
      }
      await page.evaluate(() => window.LisboaPerf.reset());
      await page.waitForTimeout(4100);
      const sample = await page.evaluate(() => {
        const stats = window.LisboaPerf.snapshot();
        const game = document.querySelector("#game");
        const canvas = game.querySelector("canvas");
        return {
          gpu: stats.renderer,
          frame: Number(game.dataset.frame),
          quality: game.dataset.graphics,
          width: canvas.width,
          height: canvas.height,
          tiles: Number(game.dataset.chunks),
          fps: stats.fps,
          p95: +stats.frameTimeMs.p95.toFixed(1),
          worst: +stats.frameTimeMs.max.toFixed(1),
          draws: Math.round(stats.drawCallsPerFrame),
          triangles: Math.round(stats.trianglesPerFrame),
          ...window.resourceCounts,
        };
      });
      await session.send("HeapProfiler.collectGarbage");
      const heap = await session.send("Runtime.getHeapUsage");
      const row = {
        name,
        lap,
        seconds: Math.round((Date.now() - start) / 1000),
        ...sample,
        heapMiB: +(heap.usedSize / 1048576).toFixed(2),
        externalMiB: +(heap.backingStorageSize / 1048576).toFixed(2),
      };
      assert.ok(row.frame > (report.rows.at(-1)?.frame ?? 0) && row.draws > 0 && row.tiles >= 12);
      report.rows.push(row);
      console.log(JSON.stringify(row));
      await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
      // Optional, local-only diagnostics for distinguishing V8 warm-up
      // from retained game objects. Snapshot only after the timed sample.
      if (
        process.env.LISBOA_HEAPS === "1" &&
        minutes >= 20 &&
        name === "belem" &&
        (lap === 1 || lap === laps - 1)
      ) {
        const stream = createWriteStream(join(out, `lap-${lap + 1}.heapsnapshot`));
        const append = ({ chunk }) => stream.write(chunk);
        session.on("HeapProfiler.addHeapSnapshotChunk", append);
        try {
          await session.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
        } finally {
          session.off("HeapProfiler.addHeapSnapshotChunk", append);
          stream.end();
          await once(stream, "finish");
        }
      }
      if (!lap)
        await page
          .locator("#game canvas")
          .first()
          .screenshot({ path: join(out, name + ".jpg"), quality: 84 });
    }
  if (minutes >= 20) {
    // Drop the first circuit to warm the program and model caches. Compare
    // averages across whole circuits so a dense district and a quiet one
    // are never used as one another's memory baselines.
    const mean = (rows, get) => rows.reduce((sum, row) => sum + get(row), 0) / rows.length;
    const series = (get) =>
      Array.from(
        { length: laps },
        (_, index) =>
          +mean(
            report.rows.filter((row) => row.lap === index),
            get,
          ).toFixed(2),
      );
    const metrics = {
      heapMiB: series((row) => row.heapMiB),
      externalMiB: series((row) => row.externalMiB),
      glMiB: series((row) => (row.textureBytes + row.bufferBytes) / 1048576),
      buffers: series((row) => row.buffers),
      programs: series((row) => row.programs),
      textures: series((row) => row.textures),
    };
    report.circuitMeans = metrics;
    console.log("Circuit means", metrics);
    // Flag obvious retention. Live traffic can change the number of cars,
    // so the raw counts and smaller drifts still need review.
    report.growthWarnings = Object.entries(metrics).flatMap(([key, values]) => {
      const first = values[1],
        last = values.at(-1);
      const increasing = values.slice(2).every((v, i) => v > values[i + 1]);
      return increasing && last > first * 1.05 ? [key] : [];
    });
    await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
    assert.deepEqual(report.growthWarnings, [], "sustained growth across streaming loops");
  }
  assert.deepEqual(report.errors, []);
} finally {
  await browser.close();
}
