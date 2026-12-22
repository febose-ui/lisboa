import { afterEach, describe, expect, it } from "vitest";
import { ShaderChunk } from "three";
import { installStreamHaze } from "./stream-haze";

describe("stream haze", () => {
  afterEach(() => installStreamHaze());

  it("adds one closing fade to the stock fog and can be undone", () => {
    const stock = ShaderChunk.fog_fragment;
    installStreamHaze({ start: 640, end: 900 });
    installStreamHaze({ start: 500, end: 700 });
    const fades = ShaderChunk.fog_fragment.match(/smoothstep\( 500\.0, 700\.0, vFogDepth \)/g);
    // Fails if a three upgrade renames the line this patches.
    expect(fades).toHaveLength(1);
    expect(ShaderChunk.fog_fragment).not.toContain("640.0");
    installStreamHaze();
    expect(ShaderChunk.fog_fragment).toBe(stock);
  });
});
