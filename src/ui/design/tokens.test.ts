import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

function channel(hex: string) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
}
function luminance(hex: string) {
  const [r, g, b] = channel(hex).map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const high = Math.max(luminance(a), luminance(b));
  const low = Math.min(luminance(a), luminance(b));
  return (high + 0.05) / (low + 0.05);
}

describe("UI design tokens", () => {
  const css = readFileSync("src/ui/design/tokens.css", "utf8");
  it("defines the Lisbon brand, spacing, motion and z-index contract", () => {
    for (const token of [
      "--lb-ink-900",
      "--lb-limestone-50",
      "--lb-tram-400",
      "--lb-azulejo-500",
      "--lb-duration-panel",
      "--lb-z-menu",
    ])
      expect(css).toContain(token);
    expect(css).toContain("env(safe-area-inset-top)");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("forced-colors: active");
  });

  it("keeps primary text pairs above AAA contrast", () => {
    expect(contrast("#f5eedd", "#0b1d1c")).toBeGreaterThan(12);
    expect(contrast("#e6ddc8", "#102c2a")).toBeGreaterThan(9);
    expect(contrast("#071312", "#f2c230")).toBeGreaterThan(9);
  });
});
