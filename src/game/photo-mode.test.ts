import { describe, expect, it } from "vitest";
import {
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
} from "three";
import {
  isMissionGuide,
  PHOTO_CAMERA_LIMITS,
  photoApertureValue,
  photoDirection,
  photoCaptureScale,
  photoMoveVector,
  photoSubjectFocus,
  photoWheelFov,
  yawPitchFromLook,
} from "./photo-mode";
import { dampAngle, shortestAngle } from "./game-camera";

describe("photo mode camera math", () => {
  it("uses the game heading convention: yaw zero faces north along negative z", () => {
    const forward = photoDirection(0, 0);
    expect(forward.x).toBeCloseTo(0, 8);
    expect(forward.y).toBeCloseTo(0, 8);
    expect(forward.z).toBeCloseTo(-1, 8);
  });

  it("round-trips eye/look orientation through yaw and pitch", () => {
    const eye = { x: 10, y: 4, z: -6 };
    const yaw = 0.72;
    const pitch = -0.31;
    const direction = photoDirection(yaw, pitch);
    const look = {
      x: eye.x + direction.x * 40,
      y: eye.y + direction.y * 40,
      z: eye.z + direction.z * 40,
    };
    const actual = yawPitchFromLook(eye, look);
    expect(actual.yaw).toBeCloseTo(yaw, 6);
    expect(actual.pitch).toBeCloseTo(pitch, 6);
  });

  it("moves along the viewed direction, strafes right and rises independently", () => {
    const forward = photoMoveVector(0, 0, {
      forward: 1,
      right: 0,
      up: 0,
      lookX: 0,
      lookY: 0,
      sprint: false,
    });
    expect(forward.z).toBeCloseTo(-1, 8);
    const right = photoMoveVector(0, 0, {
      forward: 0,
      right: 1,
      up: 0,
      lookX: 0,
      lookY: 0,
      sprint: false,
    });
    expect(right.x).toBeCloseTo(1, 8);
    const up = photoMoveVector(0, 0, {
      forward: 0,
      right: 0,
      up: 1,
      lookX: 0,
      lookY: 0,
      sprint: false,
    });
    expect(up.y).toBeCloseTo(1, 8);
  });

  it("clamps analogue input and maps depth-of-field aperture into shader units", () => {
    const move = photoMoveVector(0, 0, {
      forward: 8,
      right: -4,
      up: 2,
      lookX: 0,
      lookY: 0,
      sprint: true,
    });
    expect(Math.hypot(move.x, move.z)).toBeCloseTo(Math.SQRT2, 6);
    expect(move.y).toBeCloseTo(1, 8);
    expect(photoApertureValue(2)).toBe(PHOTO_CAMERA_LIMITS.maxAperture);
    expect(photoApertureValue(-1)).toBe(0);
    expect(photoApertureValue(0.5)).toBeCloseTo(PHOTO_CAMERA_LIMITS.maxAperture / 2, 10);
  });

  it("quantizes photo capture supersampling to safe 25-percent steps", () => {
    expect(photoCaptureScale(0.8)).toBe(1);
    expect(photoCaptureScale(1.26)).toBe(1.25);
    expect(photoCaptureScale(2)).toBe(1.5);
    expect(photoCaptureScale(Number.NaN)).toBe(1);
  });
});

describe("smooth chase camera angles", () => {
  it("takes the shortest turn across the ±π seam", () => {
    expect(shortestAngle(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 6);
    expect(shortestAngle(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2, 6);
  });

  it("damps towards the target without overshoot", () => {
    const first = dampAngle(0, 1, 6.5, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(1);
    const second = dampAngle(first, 1, 6.5, 1 / 60);
    expect(second).toBeGreaterThan(first);
    expect(second).toBeLessThan(1);
  });
});

describe("photo mode framing", () => {
  it("starts focused on the person being played, within the lens limits", () => {
    expect(photoSubjectFocus({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: 0 })).toBe(5);
    expect(photoSubjectFocus({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 })).toBe(
      PHOTO_CAMERA_LIMITS.minFocus,
    );
  });

  it("zooms with the wheel and stops at the limits", () => {
    expect(photoWheelFov(50, -100)).toBeLessThan(50);
    expect(photoWheelFov(50, 1e6)).toBe(PHOTO_CAMERA_LIMITS.maxFov);
    expect(photoWheelFov(50, -1e6)).toBe(PHOTO_CAMERA_LIMITS.minFov);
  });

  it("removes mission guidance and leaves the city alone", () => {
    const signs = new Object3D();
    signs.name = "job-markers";
    expect(isMissionGuide(signs)).toBe(true);
    const arrow = new Mesh(new ConeGeometry(), new MeshBasicMaterial());
    arrow.name = "mission-arrow";
    expect(isMissionGuide(arrow)).toBe(true);
    expect(isMissionGuide(new Mesh(new ConeGeometry(), new MeshBasicMaterial()))).toBe(false);
    expect(isMissionGuide(new Mesh(new ConeGeometry(), new MeshStandardMaterial()))).toBe(false);
    expect(isMissionGuide(new Group())).toBe(false);
  });
});
