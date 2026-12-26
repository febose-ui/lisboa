import { afterEach, expect, it, vi } from "vitest";
import { cityModel, loadCityModel } from "./city-models";

afterEach(() => vi.unstubAllGlobals());

it("uses the procedural city without requests or cached sculpts for models=0", async () => {
  vi.stubGlobal("location", { search: "?world=lisbon&models=0" });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(await loadCityModel("bica")).toBeUndefined();
  expect(cityModel("bica")).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});
