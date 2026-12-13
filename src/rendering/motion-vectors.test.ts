import { Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { VEHICLE_MOTION_LAYER } from "../vehicles/visual";
import { MOTION_LAYER, markMoving } from "./motion-vectors";

describe("motion vector layer", () => {
  it("is the layer the vehicle library tags its bodies with", () => {
    expect(VEHICLE_MOTION_LAYER).toBe(MOTION_LAYER);
  });

  it("marks every descendant without hiding it from the main camera", () => {
    const root = new Group();
    const child = new Mesh();
    root.add(new Group().add(child));
    markMoving(root);
    expect(child.layers.isEnabled(MOTION_LAYER)).toBe(true);
    expect(child.layers.isEnabled(0)).toBe(true);
  });
});
