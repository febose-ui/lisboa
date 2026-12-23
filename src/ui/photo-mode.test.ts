import { describe, expect, it } from "vitest";
import {
  adjustPhotoFov,
  applyPhotoFilter,
  bumpPhotoAlbum,
  createPhotoCamera,
  cycleValue,
  isPhotoFilter,
  movePhotoCamera,
  nearestPhotoTimePreset,
  nextPhotoFilter,
  orbitPhotoCamera,
  photoCameraDirection,
  photoCameraPosition,
  photoFileName,
  photoFilterCss,
  PHOTO_ALBUM_KEY,
  PHOTO_CAMERA_LIMITS,
  PHOTO_FILTERS,
  PHOTO_TIME_PRESETS,
  PHOTO_WEATHER_PRESETS,
  photoWeatherState,
  readPhotoAlbum,
  zoomPhotoCamera,
} from "./photo-mode";

describe("photo mode filters", () => {
  it("offers none, vivid, sepia and noir with distinct looks", () => {
    expect(PHOTO_FILTERS.map((filter) => filter.id)).toEqual(["none", "vivid", "sepia", "noir"]);
    expect(photoFilterCss("none")).toBe("none");
    for (const filter of PHOTO_FILTERS.slice(1)) {
      expect(filter.css).not.toBe("none");
      expect(filter.css).not.toBe("");
    }
    expect(new Set(PHOTO_FILTERS.map((filter) => filter.css)).size).toBe(PHOTO_FILTERS.length);
  });

  it("cycles forward and backward and wraps", () => {
    expect(nextPhotoFilter("none")).toBe("vivid");
    expect(nextPhotoFilter("vivid")).toBe("sepia");
    expect(nextPhotoFilter("sepia")).toBe("noir");
    expect(nextPhotoFilter("noir")).toBe("none");
    expect(nextPhotoFilter("none", -1)).toBe("noir");
    expect(isPhotoFilter("sepia")).toBe(true);
    expect(isPhotoFilter("bogus")).toBe(false);
    expect(isPhotoFilter(undefined)).toBe(false);
  });

  it("applies pixel looks for the saved PNG", () => {
    const original = new Uint8ClampedArray([200, 100, 50, 128]);
    const untouched = new Uint8ClampedArray(original);
    applyPhotoFilter(untouched, "none");
    expect([...untouched]).toEqual([...original]);

    const sepia = new Uint8ClampedArray(original);
    applyPhotoFilter(sepia, "sepia");
    expect(sepia[0]).toBe(Math.round(0.393 * 200 + 0.769 * 100 + 0.189 * 50));
    expect(sepia[1]).toBe(Math.round(0.349 * 200 + 0.686 * 100 + 0.168 * 50));
    expect(sepia[2]).toBe(Math.round(0.272 * 200 + 0.534 * 100 + 0.131 * 50));
    expect(sepia[3]).toBe(128);

    const noir = new Uint8ClampedArray([200, 100, 50, 77]);
    applyPhotoFilter(noir, "noir");
    expect(noir[0]).toBe(noir[1]);
    expect(noir[1]).toBe(noir[2]);
    expect(noir[3]).toBe(77);

    const vivid = new Uint8ClampedArray([150, 120, 90, 255]);
    applyPhotoFilter(vivid, "vivid");
    expect(vivid[0]! - vivid[2]!).toBeGreaterThan(150 - 90);
    expect(vivid[3]).toBe(255);

    const clipped = new Uint8ClampedArray([300, -20, 999, 12]);
    applyPhotoFilter(clipped, "vivid");
    for (let index = 0; index < 3; index += 1) {
      expect(clipped[index]).toBeGreaterThanOrEqual(0);
      expect(clipped[index]).toBeLessThanOrEqual(255);
    }
    expect(clipped[3]).toBe(12);
  });
});

describe("photo mode time and weather presets", () => {
  it("matches the closest time-of-day preset, wrapping around midnight", () => {
    expect(PHOTO_TIME_PRESETS.map((preset) => preset.id)).toEqual([
      "morning",
      "afternoon",
      "sunset",
      "night",
    ]);
    expect(nearestPhotoTimePreset(8.4)).toBe("morning");
    expect(nearestPhotoTimePreset(15)).toBe("afternoon");
    expect(nearestPhotoTimePreset(20.4)).toBe("sunset");
    expect(nearestPhotoTimePreset(23.5)).toBe("night");
    expect(nearestPhotoTimePreset(0)).toBe("night");
    expect(nearestPhotoTimePreset(24)).toBe("night");
    expect(nearestPhotoTimePreset(-0.5)).toBe("night");
  });

  it("cycles preset ids and builds neutral weather states", () => {
    const ids = PHOTO_WEATHER_PRESETS.map((preset) => preset.id);
    expect(ids).toEqual(["clear", "cloudy", "rain", "fog"]);
    expect(cycleValue(ids, "clear")).toBe("cloudy");
    expect(cycleValue(ids, "fog")).toBe("clear");
    expect(cycleValue(ids, "clear", -1)).toBe("fog");
    expect(cycleValue(ids, "missing" as never)).toBe("clear");
    expect(photoWeatherState("rain")).toEqual({
      kind: "rain",
      cloudCover: 0,
      precipitation: 0,
      fog: 0,
    });
  });
});

describe("photo camera", () => {
  const pose = {
    position: [-10, 5, 20] as const,
    forward: [0, 0, -1] as const,
    fov: 54,
  };

  it("starts from the exact game camera position and direction", () => {
    const state = createPhotoCamera(pose);
    const position = photoCameraPosition(state);
    expect(position[0]).toBeCloseTo(pose.position[0]);
    expect(position[1]).toBeCloseTo(pose.position[1]);
    expect(position[2]).toBeCloseTo(pose.position[2]);
    const direction = photoCameraDirection(state.yaw, state.pitch);
    expect(direction[0]).toBeCloseTo(pose.forward[0]);
    expect(direction[1]).toBeCloseTo(pose.forward[1]);
    expect(direction[2]).toBeCloseTo(pose.forward[2]);
    expect(state.distance).toBe(PHOTO_CAMERA_LIMITS.defaultDistance);
    expect(state.fov).toBe(54);
  });

  it("reconstructs an angled view direction", () => {
    const angled = {
      position: [4, 2, -8] as const,
      forward: [0.3, -0.2, -0.9] as const,
      fov: 70,
    };
    const state = createPhotoCamera(angled);
    const position = photoCameraPosition(state);
    expect(position[0]).toBeCloseTo(angled.position[0]);
    expect(position[1]).toBeCloseTo(angled.position[1]);
    expect(position[2]).toBeCloseTo(angled.position[2]);
    const length = Math.hypot(0.3, -0.2, -0.9);
    const [dx, dy, dz] = photoCameraDirection(state.yaw, state.pitch);
    expect(dx).toBeCloseTo(0.3 / length);
    expect(dy).toBeCloseTo(-0.2 / length);
    expect(dz).toBeCloseTo(-0.9 / length);
  });

  it("orbits yaw and pitch with clamped pitch", () => {
    const state = createPhotoCamera(pose);
    const turned = orbitPhotoCamera(state, 100, 40);
    expect(turned.yaw).toBeLessThan(state.yaw);
    expect(turned.pitch).toBeLessThan(state.pitch);
    const up = orbitPhotoCamera(turned, 0, -100000);
    expect(up.pitch).toBe(PHOTO_CAMERA_LIMITS.pitch);
    const down = orbitPhotoCamera(turned, 0, 100000);
    expect(down.pitch).toBe(-PHOTO_CAMERA_LIMITS.pitch);
  });

  it("zooms distance and field of view within limits", () => {
    const state = createPhotoCamera(pose);
    let close = state;
    let far = state;
    for (let step = 0; step < 30; step += 1) {
      close = zoomPhotoCamera(close, -480);
      far = zoomPhotoCamera(far, 480);
    }
    expect(close.distance).toBe(PHOTO_CAMERA_LIMITS.minDistance);
    expect(far.distance).toBe(PHOTO_CAMERA_LIMITS.maxDistance);
    const out = zoomPhotoCamera(state, 120);
    expect(out.distance).toBeGreaterThan(state.distance);
    expect(adjustPhotoFov(state, -1000).fov).toBe(PHOTO_CAMERA_LIMITS.minFov);
    expect(adjustPhotoFov(state, 1000).fov).toBe(PHOTO_CAMERA_LIMITS.maxFov);
    expect(adjustPhotoFov(state, -6).fov).toBe(48);
  });

  it("moves focus relative to yaw, normalises diagonals and honours Shift", () => {
    const state = createPhotoCamera(pose);
    const forward = movePhotoCamera(state, { forward: 1, right: 0, up: 0, fast: false }, 1);
    expect(forward.focus[0]).toBeCloseTo(state.focus[0]);
    expect(forward.focus[1]).toBeCloseTo(state.focus[1]);
    expect(forward.focus[2]).toBeCloseTo(state.focus[2] - PHOTO_CAMERA_LIMITS.moveSpeed);

    const right = movePhotoCamera(state, { forward: 0, right: 1, up: 0, fast: false }, 1);
    expect(right.focus[0]).toBeCloseTo(state.focus[0] + PHOTO_CAMERA_LIMITS.moveSpeed);
    expect(right.focus[2]).toBeCloseTo(state.focus[2]);

    const lifted = movePhotoCamera(state, { forward: 0, right: 0, up: 1, fast: false }, 1);
    expect(lifted.focus[1]).toBeCloseTo(state.focus[1] + PHOTO_CAMERA_LIMITS.moveSpeed);

    const diagonal = movePhotoCamera(state, { forward: 1, right: 1, up: 0, fast: false }, 1);
    const travelled = Math.hypot(
      diagonal.focus[0] - state.focus[0],
      diagonal.focus[2] - state.focus[2],
    );
    expect(travelled).toBeCloseTo(PHOTO_CAMERA_LIMITS.moveSpeed);

    const fast = movePhotoCamera(state, { forward: 1, right: 0, up: 0, fast: true }, 1);
    expect(state.focus[2] - fast.focus[2]).toBeCloseTo(
      PHOTO_CAMERA_LIMITS.moveSpeed * PHOTO_CAMERA_LIMITS.fastMultiplier,
    );

    const idle = movePhotoCamera(state, { forward: 0, right: 0, up: 0, fast: true }, 1);
    expect(idle).toBe(state);
  });
});

describe("photo file names and album", () => {
  it("names downloads with a local timestamp", () => {
    const date = new Date(2026, 11, 23, 14, 5, 9);
    expect(photoFileName(date)).toBe("lisboa-photo-20261223-140509.png");
    expect(photoFileName(new Date(2027, 0, 2, 3, 4, 5))).toBe("lisboa-photo-20270102-030405.png");
  });

  it("counts album photos and survives broken or unavailable storage", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
    };
    expect(readPhotoAlbum(storage)).toBe(0);
    expect(bumpPhotoAlbum(storage)).toBe(1);
    expect(bumpPhotoAlbum(storage)).toBe(2);
    expect(memory.get(PHOTO_ALBUM_KEY)).toBe("2");
    expect(readPhotoAlbum(storage)).toBe(2);

    memory.set(PHOTO_ALBUM_KEY, "not-a-number");
    expect(readPhotoAlbum(storage)).toBe(0);
    memory.set(PHOTO_ALBUM_KEY, "-4");
    expect(readPhotoAlbum(storage)).toBe(0);
    expect(readPhotoAlbum(null)).toBe(0);

    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {},
    };
    expect(readPhotoAlbum(broken)).toBe(0);
    expect(bumpPhotoAlbum(broken)).toBe(1);
  });
});
