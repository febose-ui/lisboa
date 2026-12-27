import { expect, it } from "vitest";
import { renderPixelRatio } from "./lisbon-post";

it("uses the cheaper software scale only on Low and keeps the pixel ceiling", () => {
  expect(renderPixelRatio("low", 1280, 720, 2, true)).toBe(0.45);
  expect(renderPixelRatio("high", 1280, 720, 2, true)).toBe(0.75);
  expect(renderPixelRatio("low", 3840, 2160, 2, true)).toBe(0.25);
  expect(renderPixelRatio("low", 1280, 720, 1, false)).toBe(1);
});
