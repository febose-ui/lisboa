import { expect, it } from "vitest";
import { revealTracker } from "./travel-reveal";

it("requires a quiet queue and three complete intervals after a slow frame", () => {
  const sample = revealTracker(16.8);
  expect(sample("1", 0, true)).toBe(false);
  expect(sample("2", 16, true)).toBe(false);
  expect(sample("3", 32, false)).toBe(false);
  expect(sample("4", 48, true)).toBe(false);
  expect(sample("5", 64, true)).toBe(false);
  expect(sample("6", 98, true)).toBe(false);
  expect(sample("7", 114, true)).toBe(false);
  expect(sample("8", 130, true)).toBe(false);
  expect(sample("9", 146, true)).toBe(true);
});

it("does not mistake idle callbacks for submissions at a 30 Hz cap", () => {
  const sample = revealTracker(34);
  expect(sample(undefined, 0, true)).toBe(false);
  for (let i = 0; i < 7; i++)
    expect(sample(String(Math.floor(i / 2)), i * 16.7, true)).toBe(i === 6);
});
