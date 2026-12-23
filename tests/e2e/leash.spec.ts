import { expect, test } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";
test("plays leash ball, recalls and stows on entering the car", async ({ page }) => {
  const errors = watchErrors(page);
  await bootGame(page);
  await dismissOnboarding(page);
  const hud = page.locator("#controls");
  await expect(hud).toContainText("G leash ball");
  await page.keyboard.press("g");
  await expect(hud).toContainText("Ready");
  await page.evaluate(() => {
    const target = document.querySelector("#controls")!;
    const seen: string[] = [];
    (window as unknown as { __leashHud?: string[] }).__leashHud = seen;
    const observer = new MutationObserver(() => {
      seen.push(target.textContent ?? "");
      if (seen.length > 200) observer.disconnect();
    });
    observer.observe(target, { childList: true, subtree: true, characterData: true });
  });
  await page.keyboard.press("k");
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __leashHud?: string[] }).__leashHud ?? []),
    )
    .toEqual(expect.arrayContaining([expect.stringMatching(/In flight|Taut/)]));
  await page.keyboard.press("r");
  await expect(hud).toContainText("Ready");
  await page.keyboard.press("e");
  await expect(hud).toContainText("E exit");
  await page.keyboard.press("e");
  await expect(hud).toContainText("G leash ball");
  expect(errors).toEqual([]);
});
