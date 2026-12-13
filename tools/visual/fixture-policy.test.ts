import { expect, it } from "vitest";
import { fixtureViews, fixtureFailures, regressionLimits } from "./fixture-policy.mjs";
const views = [{ name: "a" }, { name: "b" }];
const report = {
  preset: "high",
  size: { width: 1920, height: 1080 },
  views,
  rows: views,
  errors: [],
};
it("rejects incomplete or stale visual manifests, duplicate images and reported defects", () => {
  const check = (manifest: unknown, files = ["a.png", "b.jpg"]) =>
    fixtureFailures(manifest, files, views, "high", "1920x1080");
  expect(check(report)).toEqual([]);
  for (const invalid of [
    { preset: "medium" },
    { size: {} },
    { errors: ["GL"] },
    { rows: [views[0], views[0]] },
    { views: [] },
    { rows: [views[0], { name: "b", texturePolicyIssues: [{}] }] },
  ])
    expect(check({ ...report, ...invalid }).length).toBeGreaterThan(0);
  expect(check(report, ["a.png", "a.jpg"])).toHaveLength(1);
  expect(check(report, ["b.jpg"])).toHaveLength(1);
});
it("caps differences at double measured noise and requires an override explanation", () => {
  const noiseFloor = {
    lumaCorrelationMin: 0.999,
    lumaMeanAbsDifferenceMax: 1,
    rgbMeanAbsDifferenceMax: 1.2,
    changedPixelRatioMax: 0.005,
  };
  const thresholds = {
    noiseFloor,
    default: {
      lumaCorrelationMin: 0.97,
      lumaMeanAbsDifferenceMax: 1.5,
      rgbMeanAbsDifferenceMax: 4,
      changedPixelRatioMax: 0.1,
    },
  };
  expect(regressionLimits(thresholds, "a")).toEqual({
    lumaCorrelationMin: 0.998,
    lumaMeanAbsDifferenceMax: 1.5,
    rgbMeanAbsDifferenceMax: 2.4,
    changedPixelRatioMax: 0.01,
  });
  const override = { changedPixelRatioMax: 0.02 };
  expect(() => regressionLimits({ ...thresholds, viewOverrides: { a: override } }, "a")).toThrow();
  expect(
    regressionLimits(
      { ...thresholds, viewOverrides: { a: { ...override, reason: "Animated loader" } } },
      "a",
    ).changedPixelRatioMax,
  ).toBe(0.02);
  expect(() => regressionLimits({}, "a")).toThrow();
});

it("keeps historical references separate from the current gate", () => {
  const catalogue = [...views, { name: "camera", sinceR15: true }];
  expect(fixtureViews(catalogue, true)).toEqual(views);
  expect(fixtureViews(catalogue, false)).toEqual(catalogue);
  expect(
    fixtureFailures(
      report,
      ["a.png", "b.jpg"],
      fixtureViews(catalogue, false),
      "high",
      "1920x1080",
    ),
  ).toHaveLength(3);
});
