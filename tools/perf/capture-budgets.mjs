/** Pure visual-capture budget evaluation shared by the CLI and unit tests. */

export function captureMetric(row, ...names) {
  for (const name of names) {
    const value = row?.[name];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 0;
}

export function defaultCaptureSize(budgets, preset) {
  const viewport = budgets?.visualCapture?.presets?.[preset]?.viewport;
  if (typeof viewport !== "string") return "1920x1080";
  const [width, height] = viewport.split("x").map(Number);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? `${width}x${height}`
    : "1920x1080";
}

export function evaluateVisualCapture(budgets, capture) {
  const visual = budgets?.visualCapture;
  const preset = visual?.presets?.[capture?.preset];
  if (!preset) {
    return {
      ok: false,
      failures: [`No visual capture budget for preset ${capture?.preset ?? "unknown"}`],
    };
  }
  const ignored = new Set(visual.ignoreViews ?? []);
  const failures = [];
  // Uncapped rows measure throughput without vsync. They are not frame-pacing
  // evidence and must never satisfy a budget.
  if (capture.uncapped) failures.push("Uncapped throughput probe is not budget evidence");
  if (!capture.rows?.length) failures.push("Empty capture");
  if (capture.errors?.length) failures.push(...capture.errors);
  const views = new Map(capture.views?.map((view) => [view.name, view]) ?? []);
  const seen = new Set();
  for (const row of capture.rows ?? []) {
    if (seen.has(row.name)) failures.push(`${row.name}: duplicate capture`);
    seen.add(row.name);
    const textureIssues = row.texturePolicyIssues?.length ?? 0;
    if (textureIssues > visual.texturePolicyIssues)
      failures.push(`${row.name}: ${textureIssues} texture-policy issues`);
    if (ignored.has(row.name) || row.transitional) continue;
    if (capture.version >= 2) {
      if (!Array.isArray(row.texturePolicyIssues))
        failures.push(`${row.name}: missing texture audit`);
      if (
        !(row.elapsedMs >= 5000 && row.frames > 0) ||
        Math.abs(row.fps - (row.frames * 1000) / row.elapsedMs) > 0.01
      )
        failures.push(`${row.name}: short or inconsistent frame sample`);
      const view = views.get(row.name);
      // A paused DOM menu retains the last canvas image. No GPU interval exists
      // unless the game actually submitted draws during the measured window.
      const retained =
        view?.kind === "ui" &&
        ["settings", "pause", "phone", "map"].includes(view.action) &&
        row.draws === 0;
      if (capture.version >= 3) {
        failures.push(...resourceFailures(row, preset));
        if (row.quality !== capture.preset)
          failures.push(`${row.name}: expected ${capture.preset}, rendered ${row.quality}`);
        if (row.softwareRendering) failures.push(`${row.name}: software rendering`);
      }
      if (!retained) {
        if (!(row.draws > 0 && row.triangles > 0))
          failures.push(`${row.name}: no rendered geometry`);
        if (capture.version >= 3) {
          failures.push(...gpuFailures(row.name, preset, trustedGpu(row.profile)));
        }
      }
    }
    const drawCalls = captureMetric(row, "drawCallsPerFrame", "draws");
    const triangles = captureMetric(row, "trianglesPerFrame", "triangles");
    const fps = captureMetric(row, "fps");
    const timing = row.frameTimeMs ?? row.frameMs;
    if (![timing?.p95, timing?.p99, timing?.max].every(Number.isFinite))
      failures.push(`${row.name}: missing frame timings`);
    const p95 = timing?.p95 ?? 0;
    const p99 = timing?.p99 ?? 0;
    const max = timing?.max ?? 0;
    if (drawCalls > preset.maxDrawCallsPerFrame)
      failures.push(
        `${row.name}: draw calls ${Math.round(drawCalls)} > ${preset.maxDrawCallsPerFrame}`,
      );
    if (triangles > preset.maxTrianglesPerFrame)
      failures.push(
        `${row.name}: triangles ${Math.round(triangles)} > ${preset.maxTrianglesPerFrame}`,
      );
    // Timing failures stay failures. A saturated shared host is named beside
    // them so the reader does not mistake contention for a renderer change.
    const load = hostLoadNote(row.hostLoad);
    if (fps < preset.minFps) failures.push(`${row.name}: fps ${fps} < ${preset.minFps}${load}`);
    if (p95 > preset.p95FrameMs)
      failures.push(`${row.name}: p95 ${p95} ms > ${preset.p95FrameMs} ms${load}`);
    if (preset.p99FrameMs !== undefined && p99 > preset.p99FrameMs)
      failures.push(`${row.name}: p99 ${p99} ms > ${preset.p99FrameMs} ms${load}`);
    if (preset.maxFrameMs !== undefined && max > preset.maxFrameMs)
      failures.push(`${row.name}: max frame ${max} ms > ${preset.maxFrameMs} ms${load}`);
  }
  for (const name of views.keys()) if (!seen.has(name)) failures.push(`${name}: missing capture`);
  return { ok: failures.length === 0, failures };
}

/** Suffix for a timing failure measured while the host was oversubscribed. */
export function hostLoadNote(hostLoad) {
  const load = hostLoad?.loadavg1,
    cpus = hostLoad?.cpus;
  if (!Number.isFinite(load) || !(cpus > 0) || load <= cpus) return "";
  return ` (host load ${load} on ${cpus} cores)`;
}

/**
 * Elapsed-time queries are budget evidence only when the backend reports
 * exclusive intervals. Otherwise the rig's serialised (fenced) window is used.
 */
export function trustedGpu(profile) {
  const gpu = profile?.gpu;
  if (gpu?.exclusive !== false) return gpu;
  return profile.gpuFenced ?? { status: "inclusive queries without a fenced sample" };
}

/** Pass limits allow 15% for attribution variance. Total GPU cost is a hard limit. */
export function gpuFailures(name, preset, gpu) {
  if (!preset.gpuPassMs) return [];
  if (gpu?.status !== "ready" || !Number.isFinite(gpu.totalMs) || !gpu.frames)
    return [`${name}: GPU timing ${gpu?.status ?? "missing"}`];
  if (
    !gpu.passes ||
    !Object.keys(gpu.passes).length ||
    Object.values(gpu.passes).some((cost) => !Number.isFinite(cost) || cost < 0)
  )
    return [`${name}: invalid GPU intervals`];
  const failures = [];
  if (gpu.totalMs > preset.maxGpuMs)
    failures.push(`${name}: GPU ${gpu.totalMs.toFixed(2)} ms > ${preset.maxGpuMs} ms`);
  const totals = {};
  for (const [key, value] of Object.entries(gpu.passes)) {
    const group = /^shadow\d+$/.test(key)
      ? "shadows"
      : key === "grade" || key === "sharpen"
        ? "gradeAndSharpen"
        : key;
    totals[group] = (totals[group] ?? 0) + value;
  }
  for (const [key, limit] of Object.entries(preset.gpuPassMs)) {
    const cost = totals[key] ?? 0;
    if (cost > limit * 1.15)
      failures.push(
        `${name}: GPU ${key} ${cost.toFixed(3)} ms exceeds ${limit} ms budget by ${(cost - limit).toFixed(3)} ms`,
      );
  }
  return failures;
}

export function textureFailures(name, preset, storage) {
  if (preset.maxTextureMiB === undefined) return [];
  if (!Number.isFinite(storage) || storage <= 0) return [name + ": missing GPU texture storage"];
  const excess = storage - preset.maxTextureMiB;
  return excess > 0
    ? [
        name +
          ": " +
          storage.toFixed(2) +
          " MiB exceeds texture budget by " +
          excess.toFixed(2) +
          " MiB",
      ]
    : [];
}

/** Retained menus still own the last scene's textures and linked programs. */
export function resourceFailures(row, preset) {
  const failures = textureFailures(row.name, preset, row.profile?.textureMB);
  if (preset.maxPrograms === undefined) return failures;
  const count = row.rendererPrograms;
  if (!Number.isSafeInteger(count) || count < 1)
    failures.push(`${row.name}: missing renderer program count`);
  else if (count > preset.maxPrograms)
    failures.push(
      `${row.name}: ${count} programs exceed ${preset.maxPrograms} by ${count - preset.maxPrograms}`,
    );
  return failures;
}
