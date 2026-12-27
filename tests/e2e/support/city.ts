import { existsSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/** The streamed city is generated locally, so its specs skip without it. */
export const hasCity = existsSync(new URL("../../../public/lisbon/manifest.json", import.meta.url));

/** Lets the game run a few frames, for example after a menu closes. */
export async function frames(page: Page, count = 3) {
  await page.evaluate(
    (wanted) =>
      new Promise<void>((resolve) => {
        const game = document.querySelector<HTMLElement>("#game")!;
        const until = Number(game.dataset.frame) + wanted;
        const tick = () =>
          Number(game.dataset.frame) >= until ? resolve() : requestAnimationFrame(tick);
        tick();
      }),
    count,
  );
}

/** Boots real Lisbon at Praça do Comércio on Low, without traffic, and waits for play. */
export async function bootCity(page: Page, query = "") {
  await page.goto(`/?world=lisbon&qa=1&gfx=low&traffic=0${query}`);
  await expect(page.locator("#game")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
  await page.waitForFunction(
    () => Number(document.querySelector<HTMLElement>("#game")?.dataset.frame ?? 0) > 10,
    undefined,
    { timeout: 120_000 },
  );
}
