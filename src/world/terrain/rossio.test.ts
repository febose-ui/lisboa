import { it, expect } from "vitest";
import { rossioStone } from "./rossio";
const stone = (u: number, v: number) =>
  rossioStone(-251 + u * 0.951057 + v * 0.309017, -687 - u * 0.309017 + v * 0.951057);
it("continues the wave through both chunks, alternating across a crest", () => {
  expect(stone(2.1, -0.4)).toBe("basalt");
  expect(stone(-2.1, -0.4)).toBe("limestone");
  for (const u of [-12, 0, 9]) expect(stone(u, 1.1)).toBe(stone(u, 5.9));
});
it("frames the mosaic in double bands and leaves the surrounding carriageway intact", () => {
  expect(stone(19.9, 0)).toBe("basalt");
  expect(stone(19.4, 0)).toBe("limestone");
  expect(stone(18.9, 0)).toBe("basalt");
  expect(stone(22, 0)).toBe("outside");
  expect(stone(0, -65)).toBe("outside");
});
