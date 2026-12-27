import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTIONS } from "../player/controls";
import { WORDS } from "./game-shell";
import { LESSONS, lessonHint, type Lesson } from "./onboarding";
import { CITY_CHOICES, VEHICLES_PT } from "./play-labels";
import { settingsNav, settingsPanels } from "./settings-controls";
import { RADAR_SYMBOLS } from "./pursuit-hud";

describe("PT-PT and English controls and play copy", () => {
  it("supplies both languages for every menu token, including generated controls", () => {
    const template =
      readFileSync(new URL("./game-shell.ts", import.meta.url), "utf8") +
      settingsNav +
      settingsPanels;
    const tokens = [...template.matchAll(/data-copy="([A-Za-z]+)"/g)].map((match) => match[1]!);
    expect(tokens.length).toBeGreaterThan(30);
    for (const token of tokens) expect(WORDS[token], token).toBeDefined();
    for (const [id, pair] of Object.entries({ ...WORDS, ...ACTIONS, ...LESSONS })) {
      expect(pair[0].trim(), id).not.toBe("");
      expect(pair[1].trim(), id).not.toBe("");
    }
    for (const [id, pair] of Object.entries(LESSONS)) {
      expect(pair[0].match(/\{\w+\}/g)?.sort()).toEqual(pair[1].match(/\{\w+\}/g)?.sort());
      for (const locale of ["pt-PT", "en"] as const)
        expect(lessonHint(id as Lesson, locale)).not.toMatch(/[{}]|undefined/);
    }
  });
  it("covers every selector value and offers distinct symbols independent of hue", () => {
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    for (const [id, field] of Object.entries(CITY_CHOICES)) {
      const options = html.split('id="' + id + '"')[1]!.split("</select>")[0]!;
      for (const match of options.matchAll(/option value="([^"]+)"/g))
        expect(Object.hasOwn(field.options, match[1]!)).toBe(true);
      for (const [en, pt] of [field.label, ...Object.values(field.options)]) {
        expect(en.trim()).not.toBe("");
        expect(pt.trim()).not.toBe("");
      }
    }
    const symbols = Object.values(RADAR_SYMBOLS).map((pair) => pair[1]);
    expect(new Set(symbols).size).toBe(symbols.length);
    for (const name of Object.values(VEHICLES_PT)) expect(name.trim()).not.toBe("");
  });
});

it("pairs every settings tab with one panel and keeps setting names unique", () => {
  const keys = (markup: string, expression: RegExp) =>
    [...markup.matchAll(expression)].map((match) => match[1]!).sort();
  const tabs = keys(settingsNav, /data-tab="([^"]+)"/g);
  expect(tabs).toHaveLength(7);
  expect(keys(settingsPanels, /data-page="([^"]+)"/g)).toEqual(tabs);
  const fields = keys(settingsPanels, /name="([^"]+)"/g);
  expect(new Set(fields).size).toBe(fields.length);
  for (const key of keys(settingsPanels, /data-value="([^"]+)"/g)) expect(fields).toContain(key);
});
