import { actionPrompt, ACTION_PROMPTS } from "../ui/play-labels";
import { afterEach, describe, expect, it } from "vitest";
import { readPreferences } from "../ui/game-settings";
import { lessonHint } from "../ui/onboarding";
import {
  ACTIONS,
  CONTROLS,
  DEFAULT_BINDINGS,
  PadCommands,
  assignBinding,
  browserShortcut,
  controlHints,
  gameplayCode,
  readBindings,
  useBindings,
} from "./controls";

afterEach(() => useBindings(DEFAULT_BINDINGS));

describe("controls by physical key and controller button", () => {
  it("allows every command to move to a new key and button, without stale aliases", () => {
    for (const action of CONTROLS) {
      const next = assignBinding(assignBinding(DEFAULT_BINDINGS, action, "KeyI"), action, 16);
      useBindings(next);
      expect(gameplayCode(action)).toBe("");
      expect(gameplayCode("KeyI")).toBe(action);
      expect(next.gamepad[action]).toBe(16);
      expect(readBindings(next)).toEqual(next);
    }
    expect(Object.keys(ACTIONS)).toContain("KeyJ");
  });
  it("keeps a saved remap when a new action is added", () => {
    const keyboard: Partial<Record<string, string>> = { ...DEFAULT_BINDINGS.keyboard };
    const gamepad: Partial<Record<string, number | null>> = { ...DEFAULT_BINDINGS.gamepad };
    delete keyboard.KeyZ;
    delete gamepad.KeyZ;
    // The player had moved the horn to Z before the shoulder swap existed.
    keyboard.KeyH = "KeyZ";
    const restored = readBindings({ keyboard, gamepad } as never);
    expect(restored.keyboard.KeyH).toBe("KeyZ");
    expect(restored.keyboard.KeyZ).toBe("KeyK");
    expect(restored.gamepad.KeyZ).toBeNull();
    expect(restored.keyboard.KeyW).toBe("KeyW");
  });
  it("swaps occupied controls and refreshes the tutorial, city and interior prompts", () => {
    const swapped = assignBinding(assignBinding(DEFAULT_BINDINGS, "KeyE", "KeyF"), "KeyE", 4);
    useBindings(assignBinding(swapped, "Digit1", "KeyP"));
    expect(gameplayCode("KeyE")).toBe("KeyF");
    expect(gameplayCode("KeyF")).toBe("KeyE");
    expect(swapped.gamepad.KeyQ).toBe(2);
    expect(lessonHint("enter", "pt-PT")).toContain("F ou LB");
    expect(lessonHint("enter", "en")).toContain("F or LB");
    expect(controlHints("1 Order · F leave · P phone", false)).toBe("P Order · E leave · 1 phone");
    expect(controlHints("F sair · E entrar", true)).toBe("E sair · F entrar");
    useBindings(assignBinding(swapped, "KeyA", "KeyI"));
    expect(controlHints("A levantar-se…", true)).toBe("A levantar-se…");
    expect(controlHints("WASD andar", true)).toBe("W I S D andar");
  });
  it("updates embedded prompts in both languages without rewriting ordinary words", () => {
    const en = (english: string) => english;
    const pt = (_: string, portuguese: string) => portuguese;
    for (const id of Object.keys(ACTION_PROMPTS) as (keyof typeof ACTION_PROMPTS)[]) {
      const [action, english, portuguese] = ACTION_PROMPTS[id];
      useBindings(assignBinding(DEFAULT_BINDINGS, action, "Space"));
      expect(english).toContain("{key}");
      expect(portuguese).toContain("{key}");
      expect(actionPrompt(id, en)).toContain("Space");
      expect(actionPrompt(id, pt)).toContain("Espaço");
    }
    useBindings(assignBinding(DEFAULT_BINDINGS, "KeyP", "KeyC"));
    expect(actionPrompt("capture", en)).toBe("P take photo");
    expect(actionPrompt("postcard", pt)).toBe("P · 12 €");
    expect(actionPrompt("registered", pt)).toContain("C a pé");
    useBindings(DEFAULT_BINDINGS);
    expect(actionPrompt("postcard", pt)).toBe("C · 12 €");
  });
  it("keeps menu presses out of play and releases a held button on disconnect", () => {
    const pad = new PadCommands();
    const buttons = Array.from({ length: 16 }, (_, i) => ({ pressed: i === 7 }));
    const b = assignBinding(DEFAULT_BINDINGS, "KeyW", "KeyI");
    expect(pad.read(buttons, false, b)).toEqual([]);
    expect(pad.read(buttons, true, b)).toEqual([]);
    expect(pad.read([], true, b)).toEqual([]);
    expect(pad.read(buttons, true, b)).toEqual([{ type: "keydown", code: "KeyI" }]);
    expect(pad.read(buttons, true, b)).toEqual([]);
    expect(pad.read([], true, b)).toEqual([{ type: "keyup", code: "KeyI" }]);
  });
  it("keeps Tab for the character switch unless the player swaps it away", () => {
    expect(gameplayCode("Tab")).toBe("Tab");
    expect(assignBinding(DEFAULT_BINDINGS, "KeyQ", "Tab")).toBe(DEFAULT_BINDINGS);
    const swapped = assignBinding(DEFAULT_BINDINGS, "Tab", "KeyQ");
    expect(swapped.keyboard).toMatchObject({ Tab: "KeyQ", KeyQ: "Tab" });
    expect(readBindings(swapped)).toEqual(swapped);
    useBindings(swapped);
    expect(controlHints("Q punch · 1 pistol · Tab switch character", false)).toBe(
      "Tab punch · 1 pistol · Q switch character",
    );
    // A table saved before there was a switch gains it.
    const before: Partial<Record<string, string>> = { ...DEFAULT_BINDINGS.keyboard };
    delete before.Tab;
    expect(readBindings({ keyboard: before } as never).keyboard.Tab).toBe("Tab");
  });
  it("rejects malformed or duplicate bindings independently and limits unsafe values", () => {
    const swapped = assignBinding(DEFAULT_BINDINGS, "KeyT", 3);
    const bad = { keyboard: { ...swapped.keyboard, KeyW: "KeyA" }, gamepad: swapped.gamepad };
    const settings = readPreferences(
      JSON.stringify({
        bindings: bad,
        textScale: 99,
        captions: "no",
        radioVolume: -1,
        accessibleMarkers: true,
      }),
    ).settings;
    expect(settings.bindings.keyboard).toEqual(DEFAULT_BINDINGS.keyboard);
    expect(settings.bindings.gamepad.KeyT).toBe(3);
    expect(settings).toMatchObject({
      textScale: 1.5,
      captions: true,
      radioVolume: 0,
      accessibleMarkers: true,
    });
    expect(assignBinding(swapped, "KeyW", "Tab")).toBe(swapped);
    expect(assignBinding(swapped, "KeyW", -1)).toBe(swapped);
  });

  it("leaves browser shortcuts alone unless Ctrl is one of the player's keys", () => {
    const save = { ctrlKey: true, metaKey: false };
    expect(browserShortcut({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(browserShortcut({ ctrlKey: false, metaKey: true })).toBe(true);
    expect(browserShortcut(save)).toBe(true);
    useBindings(assignBinding(DEFAULT_BINDINGS, "KeyX", "ControlLeft"));
    expect(browserShortcut(save)).toBe(false);
  });
});
