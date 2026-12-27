import { BoxGeometry, MeshBasicMaterial } from "three";
import { expect, it, vi } from "vitest";
import { buildColumn, COLUMN_MONUMENTS } from "./lisbon-columns";

it("releases every sculpt level only when the last pedestal unloads", () => {
  const parts = new Map<string, BoxGeometry>();
  const released = vi.fn();
  for (const level of ["", "-1", "-2"]) {
    for (const surface of ["stone", "bronze"]) {
      const geometry = new BoxGeometry();
      geometry.addEventListener("dispose", released);
      parts.set(`pedestal_${surface}${level}`, geometry);
    }
  }
  const terrain = { getHeightAt: () => 0, raycastGround: () => undefined };
  const material = new MeshBasicMaterial();
  const [first, second] = COLUMN_MONUMENTS.filter((site) => site.design === "pedestal");
  const a = buildColumn(first!, terrain, material, parts);
  const b = buildColumn(second!, terrain, material, parts);
  a.dispose();
  expect(released).not.toHaveBeenCalled();
  b.dispose();
  expect(released).toHaveBeenCalledTimes(6);
  const returning = buildColumn(first!, terrain, material, parts);
  returning.dispose();
  expect(released).toHaveBeenCalledTimes(12);
  material.dispose();
});
