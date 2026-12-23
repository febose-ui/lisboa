import { afterEach, describe, expect, it } from "vitest";
import { chunkSoftware, setSoftwareQuality, softwareQuality } from "./quality";

describe("software quality", () => {
  afterEach(() => setSoftwareQuality(false));

  it("defaults to full quality and follows the flag", () => {
    expect(softwareQuality()).toBe(false);
    expect(chunkSoftware({})).toBe(false);
    setSoftwareQuality(true);
    expect(softwareQuality()).toBe(true);
    expect(chunkSoftware({})).toBe(true);
  });

  it("reads the flag carried by a decoded chunk", () => {
    expect(chunkSoftware({ software: true })).toBe(true);
    expect(chunkSoftware({ software: false })).toBe(false);
  });
});
