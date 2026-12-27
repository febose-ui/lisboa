/**
 * LISBOA performance overlay.
 *
 * Plain browser script (no build step) so Playwright can inject it into either
 * the Vite dev server or a production preview. It wraps the existing WebGL
 * context's draw methods to count draw calls and triangles without importing
 * any game internals, samples requestAnimationFrame for fps, and reads the
 * Chromium JS heap when the browser exposes it.
 *
 * Usage:
 *   page.addScriptTag({ path: "tools/perf/overlay.js" });
 *   page.evaluate(() => window.LisboaPerf.start());
 *   page.evaluate(() => window.LisboaPerf.snapshot());
 *
 * All measurements are advisory. On a software rasterizer (SwiftShader,
 * llvmpipe) the fps figure is not comparable to a physical GPU benchmark; the
 * snapshot says so explicitly.
 */
(() => {
  "use strict";

  if (window.LisboaPerf) return;

  const VERSION = 3;
  const PANEL_ID = "lisboa-perf-overlay";
  const DRAW_METHODS = [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
    "drawArraysInstancedANGLE",
    "drawElementsInstancedANGLE",
    "drawRangeElements",
  ];
  const PRIMITIVE = {
    POINTS: 0,
    LINES: 1,
    LINE_LOOP: 2,
    LINE_STRIP: 3,
    TRIANGLES: 4,
    TRIANGLE_STRIP: 5,
    TRIANGLE_FAN: 6,
  };

  const state = {
    running: false,
    startedAt: 0,
    stoppedAt: 0,
    lastFrameAt: 0,
    frameTimes: [],
    bufferChanges: [],
    frameDrawCalls: [],
    frameTriangles: [],
    framePoints: [],
    frameLines: [],

    drawCalls: 0,
    triangles: 0,
    points: 0,
    lines: 0,
    frames: 0,
    submitted: false,
    rafId: 0,
    context: "unknown",
    renderer: null,
    vendor: null,
    gl: null,
    observer: null,
    longTaskCount: 0,
    longTaskMs: 0,
    allocationCount: 0,
    allocationBytes: 0,
    panel: null,
    panelAt: 0,
  };

  function isSoftware(renderer, vendor) {
    return /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(
      `${renderer ?? ""} ${vendor ?? ""}`,
    );
  }

  function detectContext() {
    const game = document.querySelector("#game");
    if (game && game.getAttribute("data-world") === "real") return "integrated-world";
    if (window.__lisboaQA && window.__lisboaQA.world === "real") return "integrated-world";
    const label = document.querySelector("#game .location");
    const text = label ? label.textContent || "" : "";
    if (/test scene|fixture|phase 0/i.test(text)) return "scaffold-fixture";
    return "unknown";
  }

  function readRenderer(gl) {
    try {
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      state.vendor = extension
        ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL)
        : gl.getParameter(gl.VENDOR);
      state.renderer = extension
        ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
    } catch {
      state.renderer = null;
      state.vendor = null;
    }
  }

  function addPrimitives(mode, count, instances) {
    const multiplier = Math.max(1, Number(instances) || 1);
    const total = count * multiplier;
    switch (mode) {
      case PRIMITIVE.POINTS:
        state.points += total;
        break;
      case PRIMITIVE.LINES:
        state.lines += total / 2;
        break;
      case PRIMITIVE.LINE_STRIP:
        state.lines += Math.max(0, total - 1);
        break;
      case PRIMITIVE.LINE_LOOP:
        state.lines += total;
        break;
      case PRIMITIVE.TRIANGLES:
        state.triangles += total / 3;
        break;
      case PRIMITIVE.TRIANGLE_STRIP:
      case PRIMITIVE.TRIANGLE_FAN:
        state.triangles += Math.max(0, total - 2);
        break;
      default:
        break;
    }
  }

  function countDraw(method, args) {
    state.drawCalls += 1;
    if (method === "drawArrays") {
      addPrimitives(args[0], args[2], 1);
    } else if (method === "drawElements") {
      addPrimitives(args[0], args[1], 1);
    } else if (method === "drawRangeElements") {
      addPrimitives(args[0], args[3], 1);
    } else if (method === "drawArraysInstanced" || method === "drawArraysInstancedANGLE") {
      addPrimitives(args[0], args[2], args[3]);
    } else if (method === "drawElementsInstanced" || method === "drawElementsInstancedANGLE") {
      // WebGL: (mode, count, type, offset, instanceCount)
      addPrimitives(args[0], args[1], args[4]);
    }
  }

  function wrapContext(gl) {
    if (!gl || gl.__lisboaPerfWrapped) return;
    for (const method of DRAW_METHODS) {
      const original = gl[method];
      if (typeof original !== "function") continue;
      gl[method] = function wrappedDraw(...args) {
        countDraw(method, args);
        return original.apply(this, args);
      };
    }
    gl.__lisboaPerfWrapped = true;
  }

  function patchAll() {
    const canvas = document.querySelector("#game canvas") || document.querySelector("canvas");
    if (!canvas || !canvas.getContext) return;
    let gl = null;
    try {
      gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    } catch {
      gl = null;
    }
    if (!gl) return;
    if (gl !== state.gl) {
      state.gl = gl;
      readRenderer(gl);
      state.context = detectContext();
    }
    wrapContext(gl);
  }

  function pushCapped(list, value, cap) {
    list.push(value);
    if (list.length > cap) list.shift();
  }

  function tick(now) {
    if (!state.running) return;
    // A cap can leave one or more refreshes empty. Once this window has
    // submitted WebGL work, count time between submissions. Retained DOM
    // screens have a separate, explicitly labelled refresh-only sample.
    if (state.drawCalls && !state.submitted) {
      clearWindow();
      state.submitted = true;
    }
    const previous = state.lastFrameAt || now;
    const delta = now - previous;
    const sampled = !state.submitted || state.drawCalls > 0;
    if (sampled) {
      state.lastFrameAt = now;
      const canvas = state.gl?.canvas;
      const last = state.bufferChanges.at(-1);
      const width = Number(canvas?.dataset?.sceneWidth) || canvas?.width;
      const height = Number(canvas?.dataset?.sceneHeight) || canvas?.height;
      if (canvas && (width !== last?.width || height !== last.height))
        pushCapped(
          state.bufferChanges,
          {
            frame: state.frameTimes.length,
            width,
            height,
          },
          128,
        );
    }
    state.frames += 1;
    if (sampled && delta > 0) {
      pushCapped(state.frameTimes, delta, 4096);
      pushCapped(state.frameDrawCalls, state.drawCalls, 4096);
      pushCapped(state.frameTriangles, state.triangles, 4096);
      pushCapped(state.framePoints, state.points, 4096);
      pushCapped(state.frameLines, state.lines, 4096);
    }
    state.drawCalls = 0;
    state.triangles = 0;
    state.points = 0;
    state.lines = 0;
    if (state.frames % 30 === 0) patchAll();
    if (state.panel && now - state.panelAt >= 250) {
      state.panelAt = now;
      renderPanel(now);
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function average(list, count) {
    if (list.length === 0) return 0;
    const start = Math.max(0, list.length - count);
    let total = 0;
    for (let i = start; i < list.length; i++) total += list[i];
    return total / (list.length - start);
  }

  function percentile(list, fraction) {
    if (list.length === 0) return 0;
    const sorted = [...list].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
    return sorted[index];
  }

  function heap() {
    const memory = performance.memory;
    if (!memory || typeof memory.usedJSHeapSize !== "number") {
      return { usedMB: null, limitMB: null };
    }
    return {
      usedMB: memory.usedJSHeapSize / 1048576,
      limitMB: typeof memory.jsHeapSizeLimit === "number" ? memory.jsHeapSizeLimit / 1048576 : null,
    };
  }

  function snapshot() {
    const elapsedMs = state.frameTimes.reduce((sum, dt) => sum + dt, 0);
    const memory = heap();
    const software = isSoftware(state.renderer, state.vendor);
    return {
      version: VERSION,
      bufferChanges: state.bufferChanges.slice(),
      frameSource: state.submitted ? "webgl" : "refresh",
      frames: state.frameTimes.length,
      elapsedMs,
      fps: elapsedMs ? (state.frameTimes.length * 1000) / elapsedMs : 0,
      frameTimeMs: {
        p50: percentile(state.frameTimes, 0.5),
        over33: state.frameTimes.filter((dt) => dt > 33).length,
        over50: state.frameTimes.filter((dt) => dt > 50).length,
        average: average(state.frameTimes, 4096),
        p95: percentile(state.frameTimes, 0.95),
        p99: percentile(state.frameTimes, 0.99),
        max: state.frameTimes.length ? Math.max(...state.frameTimes) : 0,
      },
      drawCallsPerFrame: average(state.frameDrawCalls, 4096),
      trianglesPerFrame: average(state.frameTriangles, 4096),
      pointsPerFrame: average(state.framePoints, 4096),
      linesPerFrame: average(state.frameLines, 4096),
      jsHeapMB: memory.usedMB,
      jsHeapLimitMB: memory.limitMB,
      renderer: state.renderer,
      vendor: state.vendor,
      softwareRendering: software,
      hardwareComparable: !software,
      context: state.context,
      longTasks: { count: state.longTaskCount, totalMs: state.longTaskMs },
      allocations: { count: state.allocationCount, bytes: state.allocationBytes },
      rendererInfo:
        typeof window.__lisboaQA?.rendererInfo === "function"
          ? window.__lisboaQA.rendererInfo()
          : null,
      renderScale: document.querySelector("#game")?.dataset.renderScale ?? null,
      running: state.running,
    };
  }

  function stylePanel(panel) {
    Object.assign(panel.style, {
      position: "fixed",
      top: "8px",
      right: "8px",
      zIndex: "2147483000",
      padding: "8px 10px",
      background: "rgba(13, 26, 25, 0.88)",
      border: "1px solid rgba(227, 155, 108, 0.75)",
      borderRadius: "6px",
      color: "#fff3d9",
      font: "11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace",
      whiteSpace: "pre",
      pointerEvents: "none",
      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.35)",
    });
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "off");
  }

  function row(parent, key, label) {
    const line = document.createElement("div");
    const name = document.createElement("span");
    name.textContent = `${label}: `;
    const value = document.createElement("span");
    value.dataset.perf = key;
    value.textContent = "—";
    line.append(name, value);
    parent.append(line);
    return value;
  }

  function buildPanel() {
    if (document.getElementById(PANEL_ID)) {
      state.panel = document.getElementById(PANEL_ID);
      return;
    }
    const panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.dataset.version = String(VERSION);
    stylePanel(panel);
    const title = document.createElement("div");
    title.textContent = "LISBOA perf";
    title.style.color = "#e39b6c";
    title.style.fontWeight = "600";
    panel.append(title);
    const contextLine = document.createElement("div");
    contextLine.dataset.perf = "context";
    contextLine.textContent = "context: —";
    panel.append(contextLine);
    row(panel, "fps", "fps");
    row(panel, "frame-ms", "frame");
    row(panel, "draw-calls", "draw calls");
    row(panel, "triangles", "triangles");
    row(panel, "heap", "js heap");
    row(panel, "memory", "gpu objects");
    row(panel, "timings", "profile");
    row(panel, "scale", "render scale");
    const graph = document.createElement("canvas");
    graph.width = 150;
    graph.height = 34;
    graph.dataset.perf = "graph";
    graph.style.width = "150px";
    graph.style.height = "34px";
    graph.style.marginTop = "3px";
    panel.append(graph);
    const gpuLine = document.createElement("div");
    gpuLine.dataset.perf = "gpu";
    gpuLine.textContent = "gpu: —";
    panel.append(gpuLine);
    const badge = document.createElement("div");
    badge.dataset.perf = "badge";
    badge.textContent = "";
    badge.style.color = "#f0c26a";
    panel.append(badge);
    document.body.append(panel);
    state.panel = panel;
  }

  function setText(panel, key, text) {
    const node = panel.querySelector(`[data-perf="${key}"]`);
    if (node) node.textContent = text;
  }

  function renderGraph(panel) {
    const canvas = panel.querySelector('canvas[data-perf="graph"]');
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(255,255,255,0.055)";
    context.fillRect(0, 0, width, height);
    const budgetY = height - (16.8 / 40) * height;
    context.strokeStyle = "rgba(242,194,48,0.55)";
    context.beginPath();
    context.moveTo(0, budgetY);
    context.lineTo(width, budgetY);
    context.stroke();
    const samples = state.frameTimes.slice(-120);
    if (samples.length < 2) return;
    context.strokeStyle = "#6fd0bf";
    context.beginPath();
    samples.forEach((sample, index) => {
      const x = (index / (samples.length - 1)) * width;
      const y = height - Math.min(1, sample / 40) * height;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  }

  function renderPanel(now) {
    const data = snapshot();
    const panel = state.panel;
    if (!panel) return;
    const age = state.running ? 0 : now - state.stoppedAt;
    setText(panel, "context", `context: ${data.context}${age > 0 ? " (stopped)" : ""}`);
    setText(panel, "fps", data.fps.toFixed(1));
    setText(
      panel,
      "frame-ms",
      `${data.frameTimeMs.average.toFixed(1)} ms avg · ${data.frameTimeMs.p95.toFixed(1)} p95 · ${data.frameTimeMs.p99.toFixed(1)} p99`,
    );
    setText(panel, "draw-calls", data.drawCallsPerFrame.toFixed(0));
    setText(panel, "triangles", Math.round(data.trianglesPerFrame).toLocaleString("en-GB"));
    setText(
      panel,
      "heap",
      data.jsHeapMB === null ? "unavailable" : `${data.jsHeapMB.toFixed(0)} MB`,
    );
    const profile = data.rendererInfo?.profile;
    const timings = panel.querySelector('[data-perf="timings"]');
    if (timings) timings.style.whiteSpace = "pre-line";
    const format = (values) =>
      Object.entries(values)
        .map(([name, ms]) => name + " " + ms.toFixed(2) + " ms")
        .join("\n");
    setText(
      panel,
      "timings",
      profile
        ? [
            "~" + profile.textureMB.toFixed(1) + " MiB",
            "CPU",
            format(profile.cpuMs),
            "GPU " +
              (profile.gpu.totalMs === null
                ? profile.gpu.status
                : profile.gpu.totalMs.toFixed(2) + " ms"),
            ...(profile.gpu.exclusive === false ? ["Σ ≠ GPU"] : []),
            format(profile.gpu.passes),
          ].join("\n")
        : "unavailable",
    );
    const infoMemory = data.rendererInfo?.memory;
    setText(
      panel,
      "memory",
      infoMemory
        ? `${infoMemory.geometries} geom · ${infoMemory.textures} tex · ${data.rendererInfo.programs} prog`
        : "unavailable",
    );
    setText(
      panel,
      "scale",
      data.renderScale ? `${Math.round(Number(data.renderScale) * 100)}%` : "—",
    );
    renderGraph(panel);
    setText(panel, "gpu", `gpu: ${data.renderer || "unavailable"}`);
    const badges = [];
    if (data.context === "scaffold-fixture") badges.push("SYNTHETIC FIXTURE");
    if (data.softwareRendering) badges.push("SOFTWARE RASTER — not a GPU benchmark");
    setText(panel, "badge", badges.join("\n"));
    panel.dataset.fps = data.fps.toFixed(1);
    panel.dataset.drawCalls = String(Math.round(data.drawCallsPerFrame));
    panel.dataset.triangles = String(Math.round(data.trianglesPerFrame));
    panel.dataset.heapMb = data.jsHeapMB === null ? "" : data.jsHeapMB.toFixed(1);
    panel.dataset.renderer = data.renderer || "";
    panel.dataset.context = data.context;
    panel.dataset.software = String(data.softwareRendering);
  }

  function observeLongTasks() {
    if (state.observer || typeof PerformanceObserver !== "function") return;
    try {
      state.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.longTaskCount += 1;
          state.longTaskMs += entry.duration;
        }
      });
      state.observer.observe({ entryTypes: ["longtask"] });
    } catch {
      state.observer = null;
    }
  }

  function start(options = {}) {
    if (!state.running) {
      state.running = true;
      state.startedAt = performance.now();
      state.lastFrameAt = state.startedAt;
      state.stoppedAt = 0;
      patchAll();
      setTimeout(patchAll, 250);
      setTimeout(patchAll, 1000);
      observeLongTasks();
      if (options.panel !== false) buildPanel();
      state.rafId = requestAnimationFrame(tick);
    }
    return snapshot();
  }

  function stop() {
    if (!state.running) return snapshot();
    state.running = false;
    state.stoppedAt = performance.now();
    cancelAnimationFrame(state.rafId);
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    if (state.panel) renderPanel(performance.now());
    return snapshot();
  }

  function clearWindow() {
    state.frameTimes.length = 0;
    state.bufferChanges.length = 0;
    state.lastFrameAt = 0;
    state.frameDrawCalls.length = 0;
    state.frameTriangles.length = 0;
    state.framePoints.length = 0;
    state.frameLines.length = 0;
  }

  function reset() {
    state.frames = 0;
    state.startedAt = performance.now();
    state.stoppedAt = 0;
    clearWindow();
    state.submitted = false;
    state.drawCalls = state.triangles = state.lines = state.points = 0;
    state.longTaskCount = 0;
    state.longTaskMs = 0;
    state.allocationCount = 0;
    state.allocationBytes = 0;
    return snapshot();
  }

  function autoStart() {
    const parameters = new URLSearchParams(window.location.search);
    const hash = window.location.hash || "";
    if (parameters.has("perf") || /(?:^|[#&])perf(?:=1|=true)?(?:&|$)/.test(hash)) start();
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "F9" && !event.repeat) {
      if (state.running) stop();
      else start();
    }
  });

  window.LisboaPerf = {
    version: VERSION,
    start,
    stop,
    reset,
    snapshot,
    get panel() {
      return state.panel;
    },
  };
  autoStart();
})();
