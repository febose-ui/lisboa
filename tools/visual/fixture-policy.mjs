export function fixtureViews(views, historical) {
  return historical ? views.filter((view) => !view.sinceR15) : views;
}

/** Validate the candidate before writing any baseline, and verify the same
 * invariant again when loading it in a different checkout. */
export function fixtureFailures(manifest, files, views, preset, viewport) {
  const failures = [];
  if (manifest.preset !== preset) failures.push("preset mismatch");
  if (manifest.size?.width + "x" + manifest.size?.height !== viewport)
    failures.push("viewport mismatch");
  if (!Array.isArray(manifest.errors) || manifest.errors.length)
    failures.push("browser errors or missing audit");
  const expected = views.map((v) => v.name).sort();
  if (!expected.length || expected.some((name) => !/^[-a-z0-9]+$/i.test(name)))
    failures.push("invalid view list");
  for (const [label, list] of [
    ["manifest", manifest.views?.map((v) => v.name)],
    ["rows", manifest.rows?.map((v) => v.name)],
    [
      "images",
      files
        .filter((name) => /\.(png|jpe?g|webp)$/i.test(name))
        .map((name) => name.replace(/\.[^.]+$/, "")),
    ],
  ]) {
    if (JSON.stringify(list?.sort()) !== JSON.stringify(expected))
      failures.push(label + " does not match the fixed views");
  }
  for (const row of manifest.rows ?? []) {
    if (row.texturePolicyIssues?.length) failures.push(row.name + " texture policy failed");
    if (row.quality && row.quality !== preset) failures.push(row.name + " rendered another preset");
  }
  return failures;
}

/** Correlation measures similarity, so bound the error from a perfect match. */
export function regressionLimits(thresholds, name) {
  const floor = thresholds.noiseFloor;
  const override = thresholds.viewOverrides?.[name];
  if (override && !override.reason?.trim()) throw Error(name + " needs an override reason");
  const limits = {};
  for (const key of [
    "lumaCorrelationMin",
    "lumaMeanAbsDifferenceMax",
    "rgbMeanAbsDifferenceMax",
    "changedPixelRatioMax",
  ]) {
    if (!Number.isFinite(floor?.[key]) || !Number.isFinite(thresholds.default?.[key]))
      throw Error("Missing " + key);
    const bound =
      key === "lumaCorrelationMin"
        ? Math.max(thresholds.default[key], 1 - 2 * (1 - floor[key]))
        : Math.min(thresholds.default[key], 2 * floor[key]);
    limits[key] = override?.[key] ?? bound;
    if (
      !Number.isFinite(limits[key]) ||
      limits[key] < 0 ||
      ((key === "lumaCorrelationMin" || key === "changedPixelRatioMax") && limits[key] > 1)
    )
      throw Error("Invalid " + key);
  }
  return limits;
}
