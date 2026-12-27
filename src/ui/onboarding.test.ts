import { describe, expect, it } from "vitest";
import { lessonHint, nextLesson, starterDirection, type OnboardingFrame } from "./onboarding";

const frame = (over: Partial<OnboardingFrame> = {}): OnboardingFrame => ({
  position: { x: 0, z: 0 },
  driving: false,
  speed: 0,
  braking: false,
  missionActive: true,
  objectiveId: "envelope",
  hide: false,
  ...over,
});
const fresh = { braked: false, drivenSeconds: 0 };

describe("first-mission onboarding (R7 C8)", () => {
  it("walks to the envelope first, then sends the player to the car", () => {
    expect(nextLesson("walk", frame(), fresh)).toBe("walk");
    expect(nextLesson("walk", frame({ objectiveId: "printshop" }), fresh)).toBe("enter");
  });

  it("guides the player to the kerb relative to the camera as they turn", () => {
    const starter = { x: -40, z: 0 };
    expect(starterDirection(frame())).toBe("");
    expect(starterDirection(frame({ starter }))).toBe("← 40 m");
    expect(starterDirection(frame({ starter, viewHeading: Math.PI / 2 }))).toBe("↑ 40 m");
    expect(starterDirection(frame({ starter, viewHeading: -Math.PI / 2 }))).toBe("↓ 40 m");
    expect(starterDirection(frame({ starter, position: { x: -42, z: 2 } }))).toBe("↗ 3 m");
  });

  it("keeps the envelope first even when a player enters the car early", () => {
    expect(nextLesson("walk", frame({ driving: true }), fresh)).toBe("walk");
    expect(lessonHint("walk", "en", true)).toContain("on foot");
    expect(lessonHint("walk", "pt-PT", true)).toContain("sair do carro");
    expect(nextLesson("walk", frame({ missionActive: false }), fresh)).toBe("done");
    const delivering = frame({ driving: true, objectiveId: "printshop" });
    expect(nextLesson("walk", delivering, fresh)).toBe("drive");
    expect(nextLesson("enter", delivering, fresh)).toBe("drive");
  });

  it("teaches braking only after a few seconds of real driving", () => {
    const moving = frame({ driving: true, speed: 9, objectiveId: "printshop" });
    expect(nextLesson("drive", moving, { braked: false, drivenSeconds: 1 })).toBe("drive");
    expect(nextLesson("drive", moving, { braked: false, drivenSeconds: 4 })).toBe("brake");
  });

  it("moves on to the menus once the car has braked to a crawl", () => {
    const slow = frame({ driving: true, speed: 0.5, objectiveId: "printshop" });
    expect(nextLesson("brake", slow, { braked: false, drivenSeconds: 6 })).toBe("brake");
    expect(nextLesson("brake", slow, { braked: true, drivenSeconds: 6 })).toBe("menus");
  });
});

it("names only the device in the player's hands", () => {
  expect(lessonHint("enter", "en", false, false, false)).toContain("press E.");
  expect(lessonHint("enter", "en", false, false, true)).not.toContain("press E.");
  expect(lessonHint("walk", "en", false, false, true)).toContain("movement stick");
});
