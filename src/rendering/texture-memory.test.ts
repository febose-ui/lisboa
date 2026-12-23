import { it, expect } from "vitest";
import { textureBytes } from "./texture-memory";
it("accounts for rectangular mip chains and half float storage", () => {
  expect(textureBytes(4, 2, 3, 8)).toBe(88);
  expect(textureBytes(5, 3, 3, 4)).toBe(72);
  expect(textureBytes(1024, 1024, 1, 4)).toBe(4194304);
});
