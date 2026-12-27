import { expect, it } from "vitest";
import { stickKeys } from "./touch-controls";
import { lessonHint } from "./onboarding";

it("never pulls the handbrake while the touch stick accelerates a car", () => {
  expect(stickKeys(0, -1, true)).toEqual(["KeyW"]);
  expect(stickKeys(-0.71, -0.71, true)).toEqual(["KeyW", "KeyA"]);
  expect(stickKeys(0, -1, false)).toEqual(["KeyW", "ShiftLeft"]);
});

it("teaches the controls actually shown on each touch lesson", () => {
  expect(lessonHint("walk", "en", false, true)).toContain("left stick");
  expect(lessonHint("walk", "pt-PT", true, true)).toContain("Sair");
  expect(lessonHint("enter", "pt-PT", false, true)).toContain("Carro");
  expect(lessonHint("drive", "en", true, true)).toContain("stick");
  expect(lessonHint("brake", "en", true, true)).toContain("Brake");
  expect(lessonHint("menus", "pt-PT", false, true)).toContain("Viajar");
});
