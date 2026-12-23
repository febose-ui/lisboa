import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { parseToneMappingMode, requestedToneMapping, toneMappingConstant } from "./tone-mapping";

describe("tone-mapping selection", () => {
  it("parses only the supported photographic operators", () => {
    expect(parseToneMappingMode("aces")).toBe("aces");
    expect(parseToneMappingMode("agx")).toBe("agx");
    expect(parseToneMappingMode("neutral")).toBe("neutral");
    expect(parseToneMappingMode("reinhard")).toBeUndefined();
  });

  it("keeps ACES as the default while allowing fixed-view comparisons", () => {
    expect(requestedToneMapping(new URLSearchParams())).toBe("aces");
    expect(requestedToneMapping(new URLSearchParams("tone=agx"))).toBe("agx");
    expect(toneMappingConstant("neutral")).toBe(THREE.NeutralToneMapping);
  });
});
