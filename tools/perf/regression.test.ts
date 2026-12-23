import { describe, expect, it } from "vitest";
import {
  evaluateRegression,
  extractMetrics,
  formatRegressionMarkdown,
  profileForReport,
} from "./regression.mjs";

function report(overrides: Record<string, unknown> = {}) {
  return {
    world: { kind: "integrated-world" },
    git: { commit: "abc1234" },
    coldStart: { pageReadyMs: 2000 },
    transfer: { bytes: 5_000_000 },
    render: {
      fps: { average: 10 },
      drawCallsPerFrame: 80,
      trianglesPerFrame: 200_000,
      jsHeapMB: 130,
      longTasks: { count: 200, totalMs: 27_000 },
    },
    route: { fps: { average: 9.5, min: 7 } },
    map: { unpackMs: 1200 },
    ...overrides,
  };
}

const baseline = {
  commit: "base123",
  metrics: extractMetrics(report()),
  limits: {},
};

describe("perf regression rules", () => {
  it("maps report worlds to baseline profiles", () => {
    expect(profileForReport({ world: { kind: "integrated-world" } })).toBe("lisbon");
    expect(profileForReport({ world: { kind: "scaffold-fixture" } })).toBe("fixture");
    expect(profileForReport({ world: { kind: "unknown" } })).toBeNull();
  });

  it("passes an identical report", () => {
    const result = evaluateRegression(report(), baseline);
    expect(result.status).toBe("pass");
    expect(result.failed).toBe(0);
    expect(result.checks.every((item: { pass: boolean }) => item.pass)).toBe(true);
  });

  it("fails when route average fps drops past the ratio", () => {
    const slow = report({ route: { fps: { average: 5, min: 4 } } });
    const result = evaluateRegression(slow, baseline);
    expect(result.status).toBe("fail");
    const check = result.checks.find((item: { id: string }) => item.id === "route-average-fps");
    expect(check?.pass).toBe(false);
  });

  it("fails when draw calls or triangles grow past the ratio", () => {
    const heavy = report({
      render: {
        ...report().render,
        drawCallsPerFrame: 120,
        trianglesPerFrame: 260_000,
      },
    });
    const result = evaluateRegression(heavy, baseline);
    expect(result.checks.find((item: { id: string }) => item.id === "draw-calls")?.pass).toBe(
      false,
    );
    expect(result.checks.find((item: { id: string }) => item.id === "triangles")?.pass).toBe(false);
  });

  it("enforces the absolute transfer floor even when the baseline is smaller", () => {
    const bloated = report({ transfer: { bytes: 6_500_000 } });
    const result = evaluateRegression(bloated, baseline);
    expect(result.checks.find((item: { id: string }) => item.id === "transfer-bytes")?.pass).toBe(
      false,
    );
  });

  it("skips metrics that are unavailable in the report", () => {
    const noHeap = report({
      render: { ...report().render, jsHeapMB: null },
      map: { unpackMs: null },
    });
    const result = evaluateRegression(noHeap, baseline);
    expect(result.status).toBe("pass");
    expect(result.skipped).toBeGreaterThanOrEqual(2);
    expect(result.checks.find((item: { id: string }) => item.id === "js-heap")?.skipped).toBe(true);
  });

  it("renders a markdown table with the failing rows", () => {
    const slow = report({ route: { fps: { average: 5, min: 4 } } });
    const markdown = formatRegressionMarkdown(evaluateRegression(slow, baseline));
    expect(markdown).toContain("| Route average fps |");
    expect(markdown).toContain("FAIL");
    expect(markdown).toContain("## Regressions");
  });
});
