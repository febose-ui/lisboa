import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { assignBinding, DEFAULT_BINDINGS } from "../../src/player/controls";
import { bootCity, frames, hasCity } from "./support/city";
import { watchErrors } from "./support/game";

interface StreetQA {
  readonly player: { position: { x: number; z: number } };
  readonly photo: { state: { active: boolean; hour: number; weather: string } };
  teleport(x: number, z: number, heading: number): Promise<unknown>;
}

const photo = (page: Page) =>
  page.evaluate(() => (window as unknown as { __lisboaQA: StreetQA }).__lisboaQA.photo.state);
const position = (page: Page) =>
  page.evaluate(() => (window as unknown as { __lisboaQA: StreetQA }).__lisboaQA.player.position);

test.skip(!hasCity, "Requires local city tiles");
test.setTimeout(300_000);
test.use({ viewport: { width: 896, height: 504 } });

test("cycles the seven stations, holds audio and traps focus on the phone and map", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.addInitScript(() =>
    localStorage.setItem("lisboa:settings", JSON.stringify({ language: "pt-PT" })),
  );
  await bootCity(page);
  const game = page.locator("#game");
  const sound = page.locator("#sound-toggle");
  await expect(sound).toHaveText("Ligar som");
  await sound.click();
  await expect(game).toHaveAttribute("data-audio", "running");
  await page.locator("#radio-toggle").click();
  const program = page.locator("#radio-program");
  for (const name of [
    "Rádio Vaga 98.6",
    "Rádio Mirante 91.3",
    "Linha Noite 104.2",
    "Costa Lenta 87.9",
    "Pátio 101.5",
    "Rádio Fanal 95.7",
    "Rádio Tasca 102.8",
  ]) {
    await expect(program).toContainText(name);
    await page.keyboard.press("KeyR");
  }
  await expect(program).toContainText("Rádio Vaga 98.6");
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyP" }));
    if (!document.querySelector<HTMLButtonElement>("#road-map")?.disabled)
      throw new Error("Expected a pending graph load");
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape" }));
  });
  await expect(page.locator("#road-map")).toBeEnabled();
  await expect(game).toHaveAttribute("data-screen", "play");
  for (const [key, selector] of [
    ["KeyP", ".lisboa-phone"],
    ["KeyM", ".lisboa-map-panel"],
  ] as const) {
    await page.keyboard.press(key);
    const surface = page.locator(selector);
    await expect(surface).toBeVisible({ timeout: 60_000 });
    await expect(game).toHaveAttribute("data-audio", "paused", { timeout: 30_000 });
    await page.keyboard.press("Shift+Tab");
    expect(await surface.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Tab");
    expect(await surface.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(surface).toBeHidden();
    await expect(game).toHaveAttribute("data-audio", "running", { timeout: 30_000 });
    await expect(game).toHaveAttribute("data-character", "rui");
  }
  await page.keyboard.down("Tab");
  await expect(game).toHaveAttribute("data-wheel", "open");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await page.keyboard.up("Tab");
  await frames(page);
  await expect(game).toHaveAttribute("data-character", "rui");
  await expect(game).toHaveAttribute("data-screen", "play");
  const setButtons = async (...down: number[]) => {
    await page.evaluate((pressed) => {
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: () => [
          {
            connected: true,
            index: 0,
            mapping: "standard",
            axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 16 }, (_, id) => ({
              pressed: pressed.includes(id),
              value: Number(pressed.includes(id)),
            })),
          },
        ],
      });
    }, down);
    await frames(page, 2);
  };
  await setButtons(14);
  await expect(game).toHaveAttribute("data-weapon-state", "ready");
  await expect(page.locator("#weapon-hud")).toContainText("RT disparar");
  await setButtons(6);
  await expect(game).toHaveAttribute("data-aiming", "true");
  await setButtons(6, 7);
  await expect(game).toHaveAttribute("data-ammo", "11");
  await setButtons(2);
  await expect(game).toHaveAttribute("data-aiming", "false");
  await expect(game).toHaveAttribute("data-weapon-state", "reloading");
  await expect(program).toContainText("Rádio Vaga 98.6");
  await setButtons();
  await expect(game).toHaveAttribute("data-ammo", "12", { timeout: 30_000 });
  await setButtons(4);
  await expect(game).toHaveAttribute("data-weapon-state", "stowed");
  expect(errors, errors.join("\n")).toEqual([]);
});

test.describe("touch controls", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("walks with a rebound stick, kicks and recalls, and can tap the board while armed", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.addInitScript(
      (bindings) => localStorage.setItem("lisboa:settings", JSON.stringify({ bindings })),
      assignBinding(assignBinding(DEFAULT_BINDINGS, "KeyW", "KeyI"), "KeyG", "KeyU"),
    );
    await bootCity(page);
    const game = page.locator("#game");
    const stick = page.locator("#touch-stick");
    const begin = await position(page);
    const box = (await stick.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { id: 1, x: box.x + box.width / 2, y: box.y + 10 },
        { id: 2, x: 165, y: 285 },
      ],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { id: 1, x: box.x + box.width / 2, y: box.y + 10 },
        { id: 2, x: 240, y: 295 },
      ],
    });
    await frames(page, 6);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const end = await position(page);
    expect(Math.hypot(end.x - begin.x, end.z - begin.z)).toBeGreaterThan(0.3);
    await expect(stick.locator("i")).toHaveCSS("transform", "none");
    const more = page.locator("#touch-tools > summary");
    await more.tap();
    await page.locator('#touch-tools [data-code="KeyG"]').tap();
    await expect(game).toHaveAttribute("data-ball", "Ready");
    await page.locator('#touch-actions [data-code="KeyQ"]').tap();
    await expect(game).toHaveAttribute("data-ball", /In flight|Taut|Returning/);
    await expect(game).not.toHaveAttribute("data-player-action", "punch");
    await more.tap();
    await page.locator('#touch-tools [data-code="KeyX"]').tap();
    await expect(game).toHaveAttribute("data-ball", "Ready", { timeout: 30_000 });
    await page.evaluate(() =>
      (window as unknown as { __lisboaQA: StreetQA }).__lisboaQA.teleport(-19, 29, 0),
    );
    await frames(page);
    await page.locator('[data-weapon-action="draw"]').tap();
    await expect(game).toHaveAttribute("data-ball", "off");
    await expect(game).toHaveAttribute("data-weapon-state", "ready");
    const board = page.locator(".chapter-prompt");
    await expect(board).toBeVisible();
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 360, height: 640 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await frames(page, 2);
      expect(
        await board.evaluate((el) => {
          const a = el.getBoundingClientRect();
          return [
            ...document.querySelectorAll(
              "#weapon-dock button, #touch-actions button, #touch-stick, .drive-radar canvas",
            ),
          ].some((button) => {
            const b = button.getBoundingClientRect();
            return (
              b.width > 0 &&
              b.height > 0 &&
              a.left < b.right &&
              a.right > b.left &&
              a.top < b.bottom &&
              a.bottom > b.top
            );
          });
        }),
      ).toBe(false);
    }
    await board.tap();
    await expect(page.locator("#mission-list")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test("exports a monochrome PNG and leaves gameplay time, weather and controls intact", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await bootCity(page);
  const before = await photo(page);
  const game = page.locator("#game");
  await page.keyboard.press("KeyO");
  await page.locator('.photo-mode [data-control="preset"]').selectOption("sunset");
  await page.locator('.photo-mode [data-control="filter"]').selectOption("noir");
  await page.locator('.photo-mode [data-control="weather"]').selectOption("rain");
  expect(await photo(page)).toMatchObject({ hour: 20.5, weather: "rain", active: true });
  await page.keyboard.press("KeyH");
  await expect(page.locator(".photo-mode")).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(page.locator('.photo-mode [data-action="exit"]')).toBeFocused();
  await frames(page);
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.keyboard.press("KeyC");
  const png = await readFile(await (await download).path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  const pixels = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(
      await (await fetch("data:image/png;base64," + data)).blob(),
    );
    const ctx = new OffscreenCanvas(64, 36).getContext("2d")!;
    ctx.drawImage(picture, 0, 0, 64, 36);
    const rgba = ctx.getImageData(0, 0, 64, 36).data;
    let colour = 0;
    const values = new Set<number>();
    for (let i = 0; i < rgba.length; i += 4) {
      const red = rgba[i]!;
      colour = Math.max(colour, Math.abs(red - rgba[i + 1]!), Math.abs(red - rgba[i + 2]!));
      values.add(red);
    }
    return { colour, shades: values.size };
  }, png.toString("base64"));
  expect(pixels.colour).toBeLessThanOrEqual(1);
  expect(pixels.shades).toBeGreaterThan(20);
  await page.keyboard.press("Escape");
  await expect(game).toHaveAttribute("data-photo-mode", "false");
  await expect(game).toHaveAttribute("data-screen", "play");
  await expect(page.locator("#game > canvas").first()).toHaveCSS("filter", "none");
  expect((await photo(page)).hour).toBeCloseTo(before.hour, 1);
  expect((await photo(page)).weather).toBe(before.weather);
  expect(errors, errors.join("\n")).toEqual([]);
});
