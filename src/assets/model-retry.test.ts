import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { expect, it, vi } from "vitest";
import { loadSculpts, readySculpts } from "../world/landmarks/lisbon/sculpts";
import { cityModel } from "./city-models";

const fetchModel = vi.hoisted(() => vi.fn());
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    loadAsync = fetchModel;
  },
}));

it("shares concurrent requests and retries a missing model on the next visit", async () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const scene = new Group();
  const shape = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  shape.name = "arca";
  scene.add(shape);
  try {
    fetchModel.mockRejectedValueOnce(new Error("missing model")).mockResolvedValueOnce({ scene });
    const first = loadSculpts("fittings");
    expect(loadSculpts("fittings")).toBe(first);
    expect(await first).toBeUndefined();
    expect(cityModel("fittings")).toBeUndefined();
    expect(readySculpts("fittings")).toBeUndefined();
    expect(warning).toHaveBeenCalledOnce();
    const retry = loadSculpts("fittings");
    expect(loadSculpts("fittings")).toBe(retry);
    const parts = await retry;
    expect(parts?.has("arca")).toBe(true);
    expect(await loadSculpts("fittings")).toBe(parts);
    expect(fetchModel).toHaveBeenCalledTimes(2);
    expect(readySculpts("fittings")).toBe(parts);
  } finally {
    warning.mockRestore();
    shape.geometry.dispose();
    shape.material.dispose();
  }
});
