/**
 * Perf regression rules shared by `tools/perf/check.mjs` and its unit tests.
 *
 * The baseline lives in `tools/perf/baseline.json` and is recorded from a
 * `tools/perf/budget.mjs` report on the reference cloud SwiftShader host.
 * Ratios are deliberately loose for fps and long tasks because software
 * rasterization on a shared cloud CPU is noisy; draw calls, triangles, heap,
 * transfer bytes and cold start are tighter because they are deterministic
 * enough to catch real regressions.
 */

export const PROFILE_BY_WORLD = {
  "scaffold-fixture": "fixture",
  "integrated-world": "lisbon",
};

export const DEFAULT_LIMITS = {
  minFpsRatio: 0.85,
  minRouteAverageFps: 5,
  maxDrawCallsRatio: 1.1,
  maxDrawCallsSlack: 2,
  maxTrianglesRatio: 1.1,
  maxTrianglesSlack: 1000,
  maxHeapRatio: 1.2,
  maxHeapSlackMB: 10,
  maxLongTasksRatio: 1.5,
  maxLongTasksSlack: 10,
  maxLongTasksMsRatio: 1.5,
  maxLongTasksMsSlack: 2000,
  maxColdStartRatio: 1.5,
  maxColdStartSlackMs: 500,
  maxTransferRatio: 1.05,
  maxTransferSlackBytes: 50_000,
  maxTransferBytes: 6_000_000,
  maxMapUnpackRatio: 1.5,
  maxMapUnpackSlackMs: 500,
};

export function profileForReport(report) {
  return PROFILE_BY_WORLD[report?.world?.kind] ?? null;
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function extractMetrics(report) {
  return {
    routeAverageFps: finite(report?.route?.fps?.average),
    baselineFps: finite(report?.render?.fps?.average),
    routeMinFps: finite(report?.route?.fps?.min),
    drawCallsPerFrame: finite(report?.render?.drawCallsPerFrame),
    trianglesPerFrame: finite(report?.render?.trianglesPerFrame),
    jsHeapMB: finite(report?.render?.jsHeapMB),
    longTasksCount: finite(report?.render?.longTasks?.count),
    longTasksMs: finite(report?.render?.longTasks?.totalMs),
    coldStartMs: finite(report?.coldStart?.pageReadyMs),
    transferBytes: finite(report?.transfer?.bytes),
    mapUnpackMs: finite(report?.map?.unpackMs),
  };
}

function check(id, label, measured, baseline, limit, unit, direction, note) {
  if (measured === null) {
    return {
      id,
      label,
      measured: null,
      baseline,
      limit,
      unit,
      direction,
      pass: true,
      skipped: true,
      note: note ?? "not measured in this run",
    };
  }
  if (baseline === null) {
    return {
      id,
      label,
      measured,
      baseline: null,
      limit,
      unit,
      direction,
      pass: true,
      skipped: true,
      note: note ?? "no baseline recorded for this metric",
    };
  }
  const pass = direction === "min" ? measured >= limit : measured <= limit;
  return {
    id,
    label,
    measured,
    baseline,
    limit,
    unit,
    direction,
    pass,
    skipped: false,
    ...(note ? { note } : {}),
  };
}

export function evaluateRegression(report, baseline, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(baseline?.limits ?? {}), ...(options.limits ?? {}) };
  const measured = extractMetrics(report);
  const base = baseline?.metrics ?? {};
  const checks = [];

  checks.push(
    check(
      "route-average-fps",
      "Route average fps",
      measured.routeAverageFps,
      base.routeAverageFps,
      base.routeAverageFps === null || base.routeAverageFps === undefined
        ? null
        : Math.max(base.routeAverageFps * limits.minFpsRatio, limits.minRouteAverageFps),
      "fps",
      "min",
    ),
  );
  checks.push(
    check(
      "baseline-fps",
      "Baseline fps (2 s post-boot)",
      measured.baselineFps,
      base.baselineFps,
      base.baselineFps === null || base.baselineFps === undefined
        ? null
        : base.baselineFps * limits.minFpsRatio,
      "fps",
      "min",
    ),
  );
  checks.push(
    check(
      "draw-calls",
      "Draw calls per frame",
      measured.drawCallsPerFrame,
      base.drawCallsPerFrame,
      base.drawCallsPerFrame === null || base.drawCallsPerFrame === undefined
        ? null
        : base.drawCallsPerFrame * limits.maxDrawCallsRatio + limits.maxDrawCallsSlack,
      "calls/frame",
      "max",
    ),
  );
  checks.push(
    check(
      "triangles",
      "Triangles per frame",
      measured.trianglesPerFrame,
      base.trianglesPerFrame,
      base.trianglesPerFrame === null || base.trianglesPerFrame === undefined
        ? null
        : base.trianglesPerFrame * limits.maxTrianglesRatio + limits.maxTrianglesSlack,
      "triangles/frame",
      "max",
    ),
  );
  checks.push(
    check(
      "js-heap",
      "JS heap",
      measured.jsHeapMB,
      base.jsHeapMB,
      base.jsHeapMB === null || base.jsHeapMB === undefined
        ? null
        : base.jsHeapMB * limits.maxHeapRatio + limits.maxHeapSlackMB,
      "MB",
      "max",
    ),
  );
  checks.push(
    check(
      "long-tasks-count",
      "Long tasks (count)",
      measured.longTasksCount,
      base.longTasksCount,
      base.longTasksCount === null || base.longTasksCount === undefined
        ? null
        : base.longTasksCount * limits.maxLongTasksRatio + limits.maxLongTasksSlack,
      "tasks",
      "max",
    ),
  );
  checks.push(
    check(
      "long-tasks-ms",
      "Long tasks (total)",
      measured.longTasksMs,
      base.longTasksMs,
      base.longTasksMs === null || base.longTasksMs === undefined
        ? null
        : base.longTasksMs * limits.maxLongTasksMsRatio + limits.maxLongTasksMsSlack,
      "ms",
      "max",
    ),
  );
  checks.push(
    check(
      "cold-start",
      "Cold start to ready",
      measured.coldStartMs,
      base.coldStartMs,
      base.coldStartMs === null || base.coldStartMs === undefined
        ? null
        : base.coldStartMs * limits.maxColdStartRatio + limits.maxColdStartSlackMs,
      "ms",
      "max",
    ),
  );
  checks.push(
    check(
      "transfer-bytes",
      "Initial transfer",
      measured.transferBytes,
      base.transferBytes,
      base.transferBytes === null || base.transferBytes === undefined
        ? null
        : Math.min(
            base.transferBytes * limits.maxTransferRatio + limits.maxTransferSlackBytes,
            limits.maxTransferBytes,
          ),
      "bytes",
      "max",
    ),
  );
  checks.push(
    check(
      "map-unpack",
      "Map unpack (first open)",
      measured.mapUnpackMs,
      base.mapUnpackMs,
      base.mapUnpackMs === null || base.mapUnpackMs === undefined
        ? null
        : base.mapUnpackMs * limits.maxMapUnpackRatio + limits.maxMapUnpackSlackMs,
      "ms",
      "max",
    ),
  );

  const failed = checks.filter((item) => !item.pass);
  const skipped = checks.filter((item) => item.skipped);
  return {
    profile: options.profile ?? profileForReport(report),
    commit: report?.git?.commit ?? null,
    baselineCommit: baseline?.commit ?? null,
    status: failed.length === 0 ? "pass" : "fail",
    passed: checks.length - failed.length - skipped.length,
    failed: failed.length,
    skipped: skipped.length,
    metrics: measured,
    checks,
  };
}

function formatValue(value, unit) {
  if (value === null || value === undefined) return "—";
  if (unit === "bytes") {
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (unit === "ms") return `${Math.round(value)} ms`;
  if (unit === "fps") return value.toFixed(2);
  if (unit === "MB") return `${value.toFixed(1)} MB`;
  return `${Math.round(value)} ${unit}`;
}

export function formatRegressionMarkdown(result) {
  const lines = [];
  lines.push(`# LISBOA perf regression check (${result.profile ?? "unknown"})`, "");
  lines.push(`- Report commit: \`${result.commit ?? "unknown"}\``);
  lines.push(`- Baseline commit: \`${result.baselineCommit ?? "unknown"}\``);
  lines.push(
    `- Status: **${result.status.toUpperCase()}** (${result.passed} passed, ${result.failed} failed, ${result.skipped} skipped)`,
  );
  lines.push("");
  lines.push("| Check | Measured | Baseline | Limit | Status |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const item of result.checks) {
    const status = item.skipped ? "SKIP" : item.pass ? "PASS" : "FAIL";
    lines.push(
      `| ${item.label} | ${formatValue(item.measured, item.unit)} | ${formatValue(item.baseline, item.unit)} | ${item.direction === "min" ? "≥" : "≤"} ${formatValue(item.limit, item.unit)} | ${status} |`,
    );
  }
  const failed = result.checks.filter((item) => !item.pass);
  if (failed.length > 0) {
    lines.push("", "## Regressions", "");
    for (const item of failed) {
      lines.push(
        `- **${item.label}**: measured ${formatValue(item.measured, item.unit)}, limit ${formatValue(item.limit, item.unit)} (baseline ${formatValue(item.baseline, item.unit)}).`,
      );
    }
  }
  lines.push("");
  return lines.join("\n");
}
