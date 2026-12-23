import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

const hasCity = existsSync(new URL("../../public/lisbon/manifest.json", import.meta.url));

test.describe("audio", () => {
  test("unlocks on gesture, cycles three stations and pauses for wheel and menu", async ({
    page,
  }) => {
    test.skip(!hasCity, "Requires local city tiles");
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      const holder = window as unknown as { __audioAnalysers: AnalyserNode[] };
      holder.__audioAnalysers = [];
      const createAnalyser = AudioContext.prototype.createAnalyser;
      AudioContext.prototype.createAnalyser = function () {
        const analyser = createAnalyser.call(this);
        holder.__audioAnalysers.push(analyser);
        return analyser;
      };
    });
    await bootGame(page, "/?world=lisbon&spot=plaza&gfx=fast");
    await dismissOnboarding(page);
    const game = page.locator("#game");

    await expect(page.locator("#sound-toggle")).toBeVisible();
    await expect(page.locator("#sound-toggle")).toHaveText("Enable sound");
    await expect(game).toHaveAttribute("data-audio", "idle");
    expect(
      await page.evaluate(
        () => (window as unknown as { __audioAnalysers: AnalyserNode[] }).__audioAnalysers.length,
      ),
    ).toBe(0);

    await page.locator("#sound-toggle").click();
    await expect(page.locator("#sound-toggle")).toHaveText("Mute sound");
    await expect(page.locator("#sound-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(game).toHaveAttribute("data-audio", "running");
    await expect(page.locator("#radio-toggle")).toBeEnabled();

    await page.locator("#radio-toggle").click();
    await expect(page.locator("#radio-toggle")).toHaveText("Radio on");
    await expect(page.locator("#radio-program")).toContainText("Rádio Vaga 98.6");
    const station = page.locator("#radio-station");
    await expect(station).toBeVisible();
    await station.click();
    await expect(page.locator("#radio-program")).toContainText("Rádio Fanal 104.2");
    await station.click();
    await expect(page.locator("#radio-program")).toContainText("Rádio Tasca 91.3");
    await station.click();
    await expect(page.locator("#radio-program")).toContainText("Rádio Vaga 98.6");

    await page.waitForTimeout(700);
    const peak = await page.evaluate(() => {
      const analyser = (window as unknown as { __audioAnalysers: AnalyserNode[] })
        .__audioAnalysers[0];
      if (!analyser) return 0;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      let highest = 0;
      for (const sample of samples) highest = Math.max(highest, Math.abs(sample));
      return highest;
    });
    expect(peak).toBeGreaterThan(0.0005);

    await page.keyboard.down("Tab");
    await expect(game).toHaveAttribute("data-wheel", "open");
    await expect(game).toHaveAttribute("data-audio", "paused");
    await page.waitForTimeout(300);
    await page.keyboard.up("Tab");
    await expect(game).toHaveAttribute("data-wheel", "closed");
    await expect(game).toHaveAttribute("data-audio", "running", { timeout: 15_000 });

    await page.locator("#pause-toggle").click();
    await expect(game).toHaveAttribute("data-audio", "paused");
    await page.locator('[data-action="resume"]').click();
    await expect(game).toHaveAttribute("data-audio", "running", { timeout: 15_000 });

    await page.locator("#sound-toggle").click();
    await expect(page.locator("#sound-toggle")).toHaveText("Enable sound");
    await expect(page.locator("#radio-toggle")).toBeDisabled();
    await expect(game).toHaveAttribute("data-audio", "paused");
    await page.locator("#sound-toggle").click();
    await expect(page.locator("#sound-toggle")).toHaveText("Mute sound");
    await expect(game).toHaveAttribute("data-audio", "running", { timeout: 15_000 });

    // Walking triggers material footsteps through the same cue channel.
    const beforeSteps = Number((await game.getAttribute("data-audio-cues")) ?? "0");
    await page.keyboard.down("KeyW");
    await expect
      .poll(async () => Number((await game.getAttribute("data-audio-cues")) ?? "0"), {
        timeout: 20_000,
      })
      .toBeGreaterThan(beforeSteps);
    await page.keyboard.up("KeyW");
    await expect(game).toHaveAttribute("data-audio-cue", /^step-/);

    expect(errors).toEqual([]);
  });
});
