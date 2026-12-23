import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { bootGame, diagnostics, dismissOnboarding, watchErrors } from "./support/game";

async function photoPose(page: Page): Promise<string | null> {
  return page.locator("#game").getAttribute("data-photo-pose");
}

test.describe("photo mode", () => {
  test("freezes gameplay, hides the HUD, filters, captures a PNG and restores everything", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);

    // Walk first so the frozen position is clearly away from the spawn.
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(500);
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(250);
    await expect(page.locator("#game")).toHaveAttribute("data-photo", "off");
    expect(await photoPose(page)).toBeNull();

    await page.keyboard.press("F9");
    await expect(page.locator("#game")).toHaveAttribute("data-photo", "on");
    const panel = page.locator(".photo-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toBeFocused();
    await expect(page.locator("body")).toHaveClass(/photo-mode/);
    await expect(page.locator("#controls")).toBeHidden();
    await expect(page.locator(".hud")).toBeHidden();
    await expect(page.locator(".hud-secondary")).toBeHidden();

    // Gameplay is frozen: the simulation frame and position do not advance,
    // while the photo view keeps rendering and moving the free camera.
    const frozenPosition = (await diagnostics(page)).position;
    const frozenFrame = (await diagnostics(page)).frame;
    const poseBeforeMove = await photoPose(page);
    const photoFramesBefore = Number(await page.locator("#game").getAttribute("data-photo-frame"));
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(600);
    await page.keyboard.up("KeyW");
    await expect
      .poll(async () => Number(await page.locator("#game").getAttribute("data-photo-frame")))
      .toBeGreaterThan(photoFramesBefore);
    const poseAfterMove = await photoPose(page);
    expect(poseAfterMove).not.toBe(poseBeforeMove);
    const stillFrozen = await diagnostics(page);
    expect(stillFrozen.position).toEqual(frozenPosition);
    expect(stillFrozen.frame).toBe(frozenFrame);

    // Dragging orbits the view, the wheel zooms the lens and the move pad works.
    const canvas = page.locator("#game canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    // Drag above the control panel so the pointer lands on the canvas.
    await page.mouse.move(box!.x + box!.width * 0.35, box!.y + box!.height * 0.18);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.18, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => photoPose(page)).not.toBe(poseAfterMove);
    const poseAfterDrag = await photoPose(page);
    await page.mouse.wheel(0, 240);
    await expect.poll(async () => photoPose(page)).not.toBe(poseAfterDrag);

    await panel.locator('[data-action="filter"][data-value="sepia"]').click();
    await expect(page.locator("#game")).toHaveAttribute("data-photo-filter", "sepia");
    expect(await canvas.evaluate((node) => (node as HTMLElement).style.filter)).toContain("sepia");
    await panel.locator('[data-action="time"][data-value="night"]').click();
    await expect(page.locator("#game")).toHaveAttribute("data-photo-time", "night");
    await panel.locator('[data-action="weather"][data-value="rain"]').click();
    await expect(page.locator("#game")).toHaveAttribute("data-photo-weather", "rain");

    // Keyboard shortcuts cycle filter, time and weather, then capture a PNG.
    await page.keyboard.press("KeyF");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-filter", "noir");
    await page.keyboard.press("Shift+KeyF");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-filter", "sepia");
    await page.keyboard.press("KeyT");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-time", "morning");
    await page.keyboard.press("KeyR");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-weather", "fog");
    await page.keyboard.press("KeyT");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-time", "afternoon");

    const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
    await page.keyboard.press("KeyC");
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^lisboa-photo-\d{8}-\d{6}\.png$/);
    const file = await download.path();
    expect(file).toBeTruthy();
    const bytes = await readFile(file!);
    expect(bytes.length).toBeGreaterThan(1000);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngSize = await canvas.evaluate((node) => ({
      width: (node as HTMLCanvasElement).width,
      height: (node as HTMLCanvasElement).height,
    }));
    expect(bytes.readUInt32BE(16)).toBe(pngSize.width);
    expect(bytes.readUInt32BE(20)).toBe(pngSize.height);
    expect(pngSize.width).toBeGreaterThan(100);
    await expect(page.locator(".photo-status")).toContainText("Photo saved");
    await expect(page.locator(".photo-album")).toContainText("1");
    await expect(page.locator(".photo-flash")).toHaveAttribute("aria-hidden", "true");

    // Esc leaves photo mode and restores the exact prior state.
    await page.keyboard.press("Escape");
    await expect(page.locator("#game")).toHaveAttribute("data-photo", "off");
    await expect(panel).toBeHidden();
    await expect(page.locator(".photo-mode-ui")).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/photo-mode/);
    await expect(page.locator("#controls")).toBeVisible();
    await expect(page.locator(".hud")).toBeVisible();
    await expect(page.locator(".hud-secondary")).toBeVisible();
    expect(await canvas.evaluate((node) => (node as HTMLElement).style.filter)).toBe("");
    expect(await page.locator("#game").getAttribute("data-photo-filter")).toBeNull();
    await expect(page.locator("#time")).toHaveText(/^15:\d{2}$/);
    await expect(page.locator("#game")).toHaveAttribute("data-mode", "on-foot");

    const resumedAt = (await diagnostics(page)).position;
    await page.keyboard.down("KeyW");
    await expect
      .poll(async () => JSON.stringify((await diagnostics(page)).position))
      .not.toBe(JSON.stringify(resumedAt));
    await page.keyboard.up("KeyW");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("is listed in Controls and How to play, opens from the HUD and follows pt-PT", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    const onboarding = page.locator(".onboarding");
    await expect(onboarding).toContainText("Photo mode");
    await expect(onboarding).toContainText("F9");
    await dismissOnboarding(page);

    await page.keyboard.press("Escape");
    await page.locator('[data-action="open-controls"]').click();
    const controlsBody = page.locator(".game-menu-body");
    await expect(controlsBody).toContainText("Photo mode");
    await expect(controlsBody).toContainText("Open / close photo mode");
    await expect(controlsBody).toContainText("Capture a PNG photo");
    await page.locator('[data-action="back"]').click();
    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-action="locale"][data-value="pt-PT"]').click();
    await page.locator('[data-action="back"]').click();
    await page.locator('[data-action="open-controls"]').click();
    await expect(page.locator(".game-menu-body")).toContainText("Modo fotografia");
    await expect(page.locator(".game-menu-body")).toContainText("Abrir / fechar modo fotografia");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();

    const entry = page.locator("#photo-mode-toggle");
    await expect(entry).toBeVisible();
    await entry.click();
    const panel = page.locator(".photo-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator(".photo-title")).toHaveText("Modo fotografia");
    await expect(panel.locator(".photo-capture")).toContainText("Tirar foto (PNG)");
    await expect(panel.locator('[data-action="filter"][data-value="vivid"]')).toHaveText("Vivo");

    await page.keyboard.press("KeyF");
    await expect(page.locator("#game")).toHaveAttribute("data-photo-filter", "vivid");
    for (let step = 0; step < 5; step += 1) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest(".photo-panel"))),
      ).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(entry).toBeFocused();

    // Existing Escape pause binding still works after photo mode closes.
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test.describe("mobile", () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

    test("touch users can open, move, filter, capture and close", async ({ page }) => {
      const errors = watchErrors(page);
      await bootGame(page, "/?world=fixture");
      await dismissOnboarding(page);
      await page.locator("#photo-mode-toggle").tap();
      const panel = page.locator(".photo-panel");
      await expect(panel).toBeVisible();
      const box = await panel.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      expect(box!.y + box!.height).toBeLessThanOrEqual(844);

      const poseBefore = await photoPose(page);
      const forward = panel.locator('[data-move="forward"]');
      const forwardBox = await forward.boundingBox();
      expect(forwardBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      await forward.dispatchEvent("pointerdown", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
        clientX: forwardBox!.x + 10,
        clientY: forwardBox!.y + 10,
      });
      await page.waitForTimeout(400);
      await forward.dispatchEvent("pointerup", {
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
      });
      await expect.poll(async () => photoPose(page)).not.toBe(poseBefore);

      await panel.locator('[data-action="filter"][data-value="noir"]').tap();
      await expect(page.locator("#game")).toHaveAttribute("data-photo-filter", "noir");
      const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
      await panel.locator('[data-action="capture"]').tap();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/^lisboa-photo-\d{8}-\d{6}\.png$/);
      await expect(page.locator(".photo-status")).toContainText("Photo saved");
      await expect(page.locator(".photo-album")).toContainText("1");
      await panel.locator('[data-action="exit"]').tap();
      await expect(panel).toBeHidden();
      expect(errors, errors.join("\n")).toEqual([]);
    });
  });
});
