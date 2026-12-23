import { expect, test, type Page } from "@playwright/test";
import { openLisbonMap, watchErrors } from "./support/game";

/**
 * R16.3 accessibility audit without third-party rules engines.
 * - Text contrast: WCAG 2.x ratio of each visible text run against its
 *   composited background, worst case over a black or white scene behind
 *   translucent panels. 4.5:1, or 3:1 for large text.
 * - Names: every visible control has an accessible name.
 * - Keyboard: Tab cycles inside the open dialog, every focus stop shows a
 *   visible indicator, and every settings tab opens from the keyboard.
 */
interface AuditResult {
  readonly checked: number;
  readonly contrast: string[];
  readonly unnamed: string[];
}

async function audit(page: Page, selector: string): Promise<AuditResult> {
  // Judge settled colours: focus and hover styles fade over a few frames.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  return page.evaluate((rootSelector) => {
    const root = document.querySelector(rootSelector);
    if (!root) throw new Error("missing " + rootSelector);
    const parse = (value: string) => {
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = "1"] = m[1]!.split(/[ ,/]+/).filter(Boolean);
      return [Number(r), Number(g), Number(b), Number(a)] as const;
    };
    const lum = ([r, g, b]: readonly number[]) => {
      const f = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const over = (top: readonly number[], under: readonly number[]) => {
      const a = top[3]!;
      return [0, 1, 2].map((i) => top[i]! * a + under[i]! * (1 - a));
    };
    // Composite backgrounds from the element outward over a scene extreme.
    // A gradient contributes each colour stop; the caller takes the worst.
    const backgrounds = (element: Element, scene: readonly number[]) => {
      const layers: (readonly (readonly number[])[])[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        const stops = style.backgroundImage.includes("gradient")
          ? [...style.backgroundImage.matchAll(/rgba?\([^)]+\)/g)]
              .map((match) => parse(match[0]))
              .filter((stop): stop is NonNullable<typeof stop> => Boolean(stop))
          : [];
        const colour = parse(style.backgroundColor);
        const options = stops.length ? stops : colour && colour[3] > 0 ? [colour] : [];
        if (options.length) {
          layers.push(options);
          if (options.every((option) => option[3] >= 1)) break;
        }
      }
      let results: (readonly number[])[] = [scene];
      for (const layer of layers.reverse())
        results = layer.flatMap((option) => results.map((under) => over(option, under)));
      return results;
    };
    const ratio = (a: readonly number[], b: readonly number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        box.width > 0 &&
        box.height > 0 &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0.05 &&
        !element.closest("[hidden]")
      );
    };
    const contrast: string[] = [];
    const unnamed: string[] = [];
    let checked = 0;
    for (const element of root.querySelectorAll("*")) {
      if (!visible(element)) continue;
      const ownText = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim().length > 0,
      );
      if (ownText) {
        const style = getComputedStyle(element);
        const colour = parse(style.color);
        if (colour) {
          checked++;
          const size = parseFloat(style.fontSize);
          const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
          const worst = Math.min(
            ...[
              [0, 0, 0],
              [255, 255, 255],
            ].flatMap((scene) =>
              backgrounds(element, scene).map((bg) => ratio(over(colour, bg), bg)),
            ),
          );
          if (worst < (large ? 3 : 4.5))
            contrast.push(
              `${element.tagName.toLowerCase()}.${element.className} "${element.textContent!.trim().slice(0, 32)}" ${worst.toFixed(2)}`,
            );
        }
      }
      if (element.matches("button, input, select, a[href], [role=button]")) {
        const input = element as HTMLInputElement;
        const name =
          element.getAttribute("aria-label") ||
          (element.getAttribute("aria-labelledby") ?? "")
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join("")
            .trim() ||
          element.closest("label")?.textContent?.trim() ||
          (input.labels?.[0]?.textContent ?? "").trim() ||
          element.textContent?.trim() ||
          element.getAttribute("title");
        if (!name) unnamed.push(element.outerHTML.slice(0, 90));
      }
    }
    return { checked, contrast, unnamed };
  }, selector);
}

async function keyboardWalk(page: Page, selector: string, stops = 40) {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate((root) => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) return { id: "", inside: false, indicator: false };
      const style = getComputedStyle(active);
      const indicator =
        (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== "none";
      return {
        id: active.outerHTML.slice(0, 80),
        inside: Boolean(document.querySelector(root)?.contains(active)),
        indicator,
      };
    }, selector);
    if (!state.inside) problems.push(`focus left the dialog at stop ${i}: ${state.id}`);
    else if (!state.indicator) problems.push(`no focus indicator: ${state.id}`);
    seen.add(state.id);
  }
  return { distinct: seen.size, problems };
}

const MENU = ".game-menu";

test.describe("accessibility", () => {
  test("title, pause and settings pass contrast, naming and keyboard checks", async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await page.goto("/?qa=1&gfx=low&daySeconds=86400&traffic=0");
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>("#game")?.dataset.screen === "title",
      null,
      {
        timeout: 120_000,
      },
    );
    const title = await audit(page, MENU);
    expect(title.checked).toBeGreaterThan(2);
    expect(title.contrast, "title contrast").toEqual([]);
    expect(title.unnamed, "title names").toEqual([]);
    const titleWalk = await keyboardWalk(page, MENU, 12);
    expect(titleWalk.problems, "title keyboard").toEqual([]);

    // Start, then pause with Escape and walk the pause menu.
    await page.locator('[data-action="new"]:visible').focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>("#game")?.dataset.screen === "play",
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>("#game")?.dataset.screen === "pause",
    );
    const pause = await audit(page, MENU);
    expect(pause.contrast, "pause contrast").toEqual([]);
    expect(pause.unnamed, "pause names").toEqual([]);
    expect((await keyboardWalk(page, MENU, 10)).problems, "pause keyboard").toEqual([]);

    // Settings: open from the keyboard and visit every tab with Enter.
    await page.locator('[data-action="settings"]:visible').focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>("#game")?.dataset.screen === "settings",
    );
    const tabs = await page
      .locator("[data-tab]")
      .evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.tab!));
    expect(tabs.length).toBeGreaterThanOrEqual(4);
    for (const tab of tabs) {
      await page.locator(`[data-tab="${tab}"]`).focus();
      await page.keyboard.press("Enter");
      await expect(page.locator(`[data-page="${tab}"]`)).toBeVisible();
      const result = await audit(page, MENU);
      expect(result.contrast, `${tab} contrast`).toEqual([]);
      expect(result.unnamed, `${tab} names`).toEqual([]);
      expect((await keyboardWalk(page, MENU, 30)).problems, `${tab} keyboard`).toEqual([]);
    }

    // Accessibility settings apply live.
    await page.locator('[data-tab="accessibility"]').click();
    await page.locator('select[name="colourVision"]').selectOption("protanopia");
    await page.locator('input[name="highContrast"]').check();
    const root = await page.evaluate(() => ({ ...document.documentElement.dataset }));
    expect(root.colourVision).toBe("protanopia");
    expect(root.highContrast).toBe("true");
    expect(root.accessibleMarkers).toBe("true");
    expect(errors).toEqual([]);
  });

  test("the full map passes contrast and naming checks", async ({ page }) => {
    test.setTimeout(150_000);
    const errors = watchErrors(page);
    await openLisbonMap(page);
    const result = await audit(page, '[data-map="open"]');
    expect(result.checked).toBeGreaterThan(0);
    expect(result.contrast, "map contrast").toEqual([]);
    expect(result.unnamed, "map names").toEqual([]);
    expect(errors).toEqual([]);
  });
});
