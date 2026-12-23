import { describe, expect, it } from "vitest";
import {
  HARDWARE_HAZE,
  HARDWARE_STREAMING,
  SOFTWARE_HAZE,
  SOFTWARE_STREAMING,
  streamingBudget,
} from "./budget";

describe("streaming budget", () => {
  it("keeps the hardware profile unchanged", () => {
    expect(streamingBudget(true, true)).toBe(HARDWARE_STREAMING);
    expect(HARDWARE_STREAMING).toEqual({
      viewDistance: HARDWARE_HAZE.end + 20,
      unloadDistance: 1180,
      lod0Distance: 340,
      lod1Distance: 640,
    });
  });

  it("shrinks the software ring and near LOD radius", () => {
    expect(streamingBudget(true, false)).toBe(SOFTWARE_STREAMING);
    expect(SOFTWARE_STREAMING.viewDistance).toBeLessThan(HARDWARE_STREAMING.viewDistance);
    expect(SOFTWARE_STREAMING.unloadDistance).toBeLessThan(HARDWARE_STREAMING.unloadDistance);
    expect(SOFTWARE_STREAMING.lod0Distance).toBeLessThan(HARDWARE_STREAMING.lod0Distance);
    expect(SOFTWARE_STREAMING.lod1Distance).toBeLessThan(HARDWARE_STREAMING.lod1Distance);
    expect(SOFTWARE_STREAMING.lod0Distance).toBeLessThan(SOFTWARE_STREAMING.lod1Distance);
    expect(SOFTWARE_STREAMING.lod1Distance).toBeLessThanOrEqual(SOFTWARE_STREAMING.viewDistance);
    expect(SOFTWARE_STREAMING.viewDistance).toBeLessThan(SOFTWARE_STREAMING.unloadDistance);
    expect(SOFTWARE_HAZE.end).toBeLessThan(HARDWARE_HAZE.end);
  });

  it("leaves the fixture streamer on its defaults", () => {
    expect(streamingBudget(false, true)).toBeUndefined();
    expect(streamingBudget(false, false)).toBeUndefined();
  });
});
