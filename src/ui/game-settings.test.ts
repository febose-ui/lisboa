import { describe, expect, it } from "vitest";
import { DEFAULT_INPUT_MAPPING, PlayerInputMapper } from "../player/input";
import {
  browserLanguage,
  DEFAULT_GAME_SETTINGS,
  MenuGamepad,
  readPreferences,
} from "./game-settings";

describe("LISBOA controls and preferences", () => {
  it("reads a versionless preference record and limits malformed settings", () => {
    expect(readPreferences("{").settings).toEqual(DEFAULT_GAME_SETTINGS);
    expect(
      readPreferences(
        '{"language":"pt-PT","quality":"fast","volume":2,"renderScale":0,"brightness":9,"colourLook":"golden","sensitivity":0,"deadzone":10,"invertY":true}',
      ).settings,
    ).toEqual({
      ...DEFAULT_GAME_SETTINGS,
      language: "pt-PT",
      quality: "low",
      volume: 1,
      renderScale: 0.5,
      brightness: 1.25,
      colourLook: "golden",
      sensitivity: 0.25,
      deadzone: 0.45,
      invertY: true,
    });
  });

  it("keeps automatic quality active for a volume-only save and respects legacy choices", () => {
    expect(readPreferences('{"volume":0.4}').selectedQuality).toBeUndefined();
    expect(readPreferences('{"quality":"corrupt"}').selectedQuality).toBeUndefined();
    expect(readPreferences('{"quality":"cinematic"}').selectedQuality).toBe("high");
  });

  it("keeps undefined bindings at their defaults and updates keyboard look settings", () => {
    const mapper = new PlayerInputMapper({ sensitivity: undefined, deadzone: undefined });
    expect(mapper.mapping).toEqual(DEFAULT_INPUT_MAPPING);
    mapper.keyDown("KeyW");
    expect(mapper.read(0.1).forward).toBe(1);
    mapper.configure({ invertLookY: true, sensitivity: 0.004 });
    mapper.addLook(0.1, 0.2);
    expect(mapper.read(0.1)).toMatchObject({ forward: 0, lookX: 0.1, lookY: -0.2 });
    mapper.keyDown("KeyE");
    expect(mapper.read(0.1).interact).toBe(true);
  });

  it("requires a fresh press to resume with the assigned pause button", () => {
    const pad = new MenuGamepad();
    const held = Array.from({ length: 16 }, (_, i) => ({ pressed: i === 10 }));
    expect(pad.read(held, [], 10)).toEqual(["resume"]);
    expect(pad.read(held, [], 10)).toEqual([]);
    pad.read([], [], 10);
    expect(pad.read(held, [], 10)).toEqual(["resume"]);
    expect(pad.read(held, [], null)).toEqual([]);
    for (const [id, action] of [
      [0, "activate"],
      [13, "next"],
    ] as const) {
      const input = held.map((_, i) => ({ pressed: i === id }));
      expect(pad.read(input, [], id)).toEqual([action]);
    }
  });

  it("uses standard controller menu buttons and directional edges", () => {
    const gamepad = new MenuGamepad();
    const buttons = (...pressed: number[]) =>
      Array.from({ length: 16 }, (_, index) => ({ pressed: pressed.includes(index) }));
    expect(gamepad.read(buttons(9), [0, 0])).toEqual(["pause"]);
    expect(gamepad.read(buttons(9), [0, 0])).toEqual([]);
    expect(gamepad.read(buttons(13), [0, 0])).toEqual(["next"]);
    expect(gamepad.read(buttons(0), [0, 0])).toEqual(["activate"]);
    expect(gamepad.read(buttons(1), [0, 0])).toEqual(["back"]);
    expect(gamepad.read(buttons(3), [0, 0])).toEqual(["map"]);
    expect(gamepad.read(buttons(), [0, -0.7])).toEqual(["previous"]);
    expect(gamepad.read(buttons(15), [0, 0])).toEqual(["more"]);
  });
});

it("persists a custom base preset without discarding unrelated options", () => {
  const record = readPreferences(
    JSON.stringify({
      quality: "cinematic",
      qualityMode: "custom",
      renderScale: 0.83,
      brightness: 1.1,
    }),
  );
  expect(record.settings).toMatchObject({
    quality: "high",
    qualityMode: "custom",
    renderScale: 0.83,
    brightness: 1.1,
  });
  expect(
    readPreferences('{"quality":"high","qualityMode":"invalid"}').settings.qualityMode,
  ).toBeUndefined();
  expect(readPreferences('{"quality":"low","qualityMode":"auto"}').settings.qualityMode).toBe(
    "auto",
  );
});

it("keeps grain opt-in and vignette opt-out across preference migrations", () => {
  expect(readPreferences('{"filmGrain":"yes","vignette":0}').settings).toMatchObject({
    filmGrain: false,
    vignette: true,
  });
  expect(readPreferences('{"filmGrain":true,"vignette":false}').settings).toMatchObject({
    filmGrain: true,
    vignette: false,
  });
});

it("retains supported numeric frame caps and restores the preset for unknown values", () => {
  for (const frameRateCap of [30, 60, 120])
    expect(readPreferences(JSON.stringify({ frameRateCap })).settings.frameRateCap).toBe(
      frameRateCap,
    );
  for (const frameRateCap of ["30", 45, null, 0])
    expect(readPreferences(JSON.stringify({ frameRateCap })).settings.frameRateCap).toBe("auto");
});

it("starts a first visit in the browser's language and never overrides a choice", () => {
  expect(browserLanguage(["pt-PT", "en"])).toBe("pt-PT");
  expect(browserLanguage(["pt-BR"])).toBe("pt-PT");
  expect(browserLanguage(["en-GB", "pt-PT"])).toBe("en");
  expect(browserLanguage(["fr-FR", "pt"])).toBe("pt-PT");
  expect(browserLanguage(["de"])).toBe("en");
  const portuguese = { ...DEFAULT_GAME_SETTINGS, language: "pt-PT" as const };
  expect(readPreferences(null, portuguese).settings.language).toBe("pt-PT");
  expect(readPreferences('{"language":"en"}', portuguese).settings.language).toBe("en");
});
