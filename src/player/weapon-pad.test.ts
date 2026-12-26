import { expect, it } from "vitest";
import {
  assignBinding,
  DEFAULT_BINDINGS,
  PadCommands,
  readBindings,
  weaponPadName,
} from "./controls";

function buttons(...indices: number[]) {
  return Array.from({ length: 18 }, (_, id) => ({ pressed: indices.includes(id) }));
}

it("uses the d-pad for drawing on foot, not while driving", () => {
  const pad = new PadCommands();
  const read = (context?: "on-foot" | "armed") =>
    pad.read(buttons(14, 15), true, DEFAULT_BINDINGS, context);
  expect(read("on-foot").map((e) => e.code)).toEqual(["Digit1", "Digit2"]);
  expect(read("armed")).toEqual([]);
  expect(read()).toEqual([
    { type: "keyup", code: "Digit1" },
    { type: "keyup", code: "Digit2" },
  ]);
  pad.read([], true, DEFAULT_BINDINGS);
  expect(read().map((e) => e.code)).toEqual(["ArrowLeft", "ArrowRight"]);
});

it("does not turn a held accelerator into gunfire or a held shot into walking", () => {
  const pad = new PadCommands();
  const read = (armed: boolean, ...ids: number[]) =>
    pad.read(buttons(...ids), true, DEFAULT_BINDINGS, armed ? "armed" : "on-foot");
  expect(read(false, 7)).toEqual([{ type: "keydown", code: "KeyW" }]);
  expect(read(true, 7)).toEqual([{ type: "keyup", code: "KeyW" }]);
  expect(read(true, 7)).toEqual([]);
  read(true);
  expect(read(true, 7, 6, 2).map((e) => e.code)).toEqual(["KeyU", "KeyY", "KeyR"]);
  expect(read(false, 7, 6, 2).map((e) => e.type)).toEqual(["keyup", "keyup", "keyup"]);
  expect(read(false, 7, 6, 2)).toEqual([]);
});

it("honours individual remaps and retains old controller assignments across new unbound actions", () => {
  const old = assignBinding(DEFAULT_BINDINGS, "KeyE", 16);
  const gamepad: Record<string, number | null> = { ...old.gamepad };
  delete gamepad.KeyU;
  delete gamepad.KeyY;
  expect(readBindings({ gamepad: gamepad as typeof old.gamepad })).toEqual(old);
  const custom = assignBinding(assignBinding(old, "KeyU", 17), "KeyU", "KeyN");
  expect(weaponPadName("KeyU", custom)).toBe("#18");
  expect(weaponPadName("KeyR", custom)).toBe("#17");
  expect(weaponPadName("KeyY", custom)).toBe("LT");
  const pad = new PadCommands();
  expect(pad.read(buttons(7, 17), true, custom, "armed").map((e) => e.code)).toEqual([
    "KeyW",
    "KeyN",
  ]);
  expect(pad.read([], false, custom).map((e) => e.code)).toEqual(["KeyW", "KeyN"]);
});
