import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, watchErrors } from "./support/game";

const viewports = [
  [1024, 640],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
  [390, 844],
  [844, 390],
] as const;
const regions = {
  onfoot:
    ".hud, .drive-radar, .lisboa-gps, .chapter-prompt, #game-pause, #road-map, #controls, #mission-current, #credits",
  driving:
    ".hud, .drive-radar, .drive-speed, .lisboa-gps, .chapter-prompt, #game-pause, #road-map, #controls, #mission-current, #credits",
  map: ".lisboa-map-head, .lisboa-map-stage, .lisboa-map-foot",
  pause: '.lisboa-gps, [data-view="pause"] h2, [data-view="pause"] button',
  settings: ".lisboa-gps, .game-settings-header, .settings-tabs, [data-page]:not([hidden])",
} as const;

async function auditLayout(page: Page, state: keyof typeof regions) {
  const issues: string[] = [];
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      );
    });
    const violations = await page.evaluate(
      ({ selector, menu, state }) => {
        const problems: string[] = [];
        const shown = (node: Element) =>
          node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
          node.getBoundingClientRect().width > 0;
        const label = (node: Element) =>
          node.id || node.className || node.textContent?.trim().slice(0, 30);
        const nodes = Array.from(document.querySelectorAll(selector)).filter(shown);
        if (!nodes.length) problems.push("No visible regions");
        if (menu && nodes.some((n) => n.matches(".lisboa-gps")))
          problems.push("GPS above the menu");
        if (state === "driving" && !nodes.some((n) => n.matches(".drive-speed")))
          problems.push("Missing speed indicator");
        if (
          (state === "onfoot" || state === "driving") &&
          !nodes.some((n) => n.matches(".drive-radar"))
        )
          problems.push("Missing radar");
        for (const [index, node] of nodes.entries()) {
          const a = node.getBoundingClientRect();
          if (a.left < -1 || a.right > innerWidth + 1 || a.top < -1 || a.bottom > innerHeight + 1)
            problems.push(label(node) + " outside viewport");
          for (const other of nodes.slice(0, index)) {
            if (other.contains(node) || node.contains(other)) continue;
            const b = other.getBoundingClientRect();
            if (
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
            )
              problems.push(label(node) + " overlaps " + label(other));
          }
        }
        const root = menu
          ? document.querySelector(".game-menu-panel")
          : document.querySelector(state === "map" ? ".lisboa-map-panel" : "#game");
        for (const node of root?.querySelectorAll<HTMLElement>(
          "button, label, h2, [data-copy], .lisboa-map-hint",
        ) ?? []) {
          if (!shown(node) || !node.clientWidth) continue;
          if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
            problems.push(label(node) + " clips content");
        }
        return problems;
      },
      { state, selector: regions[state], menu: state === "pause" || state === "settings" },
    );
    const name = width + "x" + height + "-" + state;
    for (const problem of violations) issues.push(name + " " + problem);
    if (process.env.LISBOA_LAYOUT_CAPTURE)
      await page.screenshot({ path: ".cache/layout/" + name + ".png" });
  }
  expect.soft(issues, state).toEqual([]);
}

test("HUD, map, pause and settings fit the viewport matrix", async ({ page }) => {
  test.setTimeout(480000);
  const errors = watchErrors(page);
  if (process.env.LISBOA_LAYOUT_CAPTURE) await mkdir(".cache/layout", { recursive: true });
  await bootGame(page, "/?world=lisbon&gfx=low&traffic=0");
  const game = page.locator("#game");
  await expect(game).toHaveAttribute("data-mode", "on-foot");
  await auditLayout(page, "onfoot");
  await page.keyboard.press("KeyM");
  await expect(page.locator(".lisboa-map-overlay")).toBeVisible({ timeout: 60000 });
  await page.waitForFunction(() => window.__lisboaQA?.map?.ready === true);
  await auditLayout(page, "map");
  await page.keyboard.press("KeyM");
  await expect(page.locator(".lisboa-map-overlay")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(game).toHaveAttribute("data-screen", "pause");
  await auditLayout(page, "pause");
  await page.locator('[data-action="settings"]:visible').click();
  await expect(game).toHaveAttribute("data-screen", "settings");
  await auditLayout(page, "settings");
  await page.keyboard.press("Escape");
  await page.locator('[data-action="resume"]:visible').click();
  await page.keyboard.press("KeyE");
  await expect(game).toHaveAttribute("data-mode", "vehicle", { timeout: 30000 });
  await auditLayout(page, "driving");
  expect(errors).toEqual([]);
});
