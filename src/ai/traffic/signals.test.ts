import { describe, expect, it } from "vitest";
import { createCrossGraphData, createFixtureRoadGraph } from "./fixtures";
import { approachAspect, buildSignalPlan, signalAspect } from "./signals";
import { DEFAULT_SIGNAL_TIMING } from "./types";

describe("traffic signals", () => {
  const plan = buildSignalPlan(
    createFixtureRoadGraph(createCrossGraphData()),
    DEFAULT_SIGNAL_TIMING,
  );

  it("alternates two phases per junction from serialized lights", () => {
    expect(signalAspect(plan, "tl:cross:ew", 0)).toBe("green");
    expect(signalAspect(plan, "tl:cross:ns", 0)).toBe("red");
    expect(signalAspect(plan, "tl:cross:ew", 10)).toBe("amber");
    expect(signalAspect(plan, "tl:cross:ns", 13.5)).toBe("green");
    expect(signalAspect(plan, "tl:cross:ew", 27)).toBe("green");
    expect(signalAspect(plan, "tl:cross:ns", 24)).toBe("amber");
    expect(signalAspect(plan, "tl:cross:ns", 25)).toBe("red");
  });

  it("resolves the controlling light for an approach edge", () => {
    expect(approachAspect(plan, "cross:c", "cross:e", 0)).toBe("green");
    expect(approachAspect(plan, "cross:c", "cross:n", 0)).toBe("red");
    expect(approachAspect(plan, "cross:c", "cross:n", 14)).toBe("green");
  });

  it("returns green where no light metadata exists", () => {
    expect(approachAspect(plan, "cross:e", "cross:e", 0)).toBe("green");
    expect(approachAspect(plan, "missing", "missing", 0)).toBe("green");
  });
});
