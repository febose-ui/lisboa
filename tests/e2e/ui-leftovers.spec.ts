import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootGame, dismissOnboarding, watchErrors } from "./support/game";

const hasLisbon = existsSync(new URL("../../public/lisbon/road-graph.json.gz", import.meta.url));

async function installKeyLog(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __keyLog: string[] }).__keyLog = log;
    window.addEventListener(
      "keydown",
      (event) => log.push(`down:${event.code}:${event.repeat}`),
      true,
    );
    window.addEventListener("keyup", (event) => log.push(`up:${event.code}`), true);
  });
}

async function keyLog(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __keyLog: string[] }).__keyLog);
}

async function position(page: Page): Promise<[number, number]> {
  const raw = await page.locator("#game").getAttribute("data-position");
  const [x, z] = (raw ?? "0,0").split(",").map(Number);
  return [x ?? 0, z ?? 0];
}

async function movedSince(page: Page, origin: [number, number]): Promise<number> {
  const now = await position(page);
  return Math.hypot(now[0] - origin[0], now[1] - origin[1]);
}

async function dispatchPointer(
  page: Page,
  selector: string,
  type: string,
  pointerId: number,
): Promise<void> {
  await page.evaluate(
    ({ selector, type, pointerId }) => {
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) throw new Error(`Missing ${selector}`);
      const rect = target.getBoundingClientRect();
      target.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: "touch",
          isPrimary: pointerId === 1,
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
    },
    { selector, type, pointerId },
  );
}

async function stickHold(page: Page, pointerId: number): Promise<void> {
  await page.evaluate((pointerId) => {
    const stick = document.querySelector<HTMLElement>("#touch-stick");
    if (!stick) throw new Error("Missing #touch-stick");
    const box = stick.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const base = {
      pointerId,
      pointerType: "touch",
      isPrimary: pointerId === 1,
      bubbles: true,
      cancelable: true,
    };
    stick.dispatchEvent(new PointerEvent("pointerdown", { ...base, clientX: x, clientY: y }));
    stick.dispatchEvent(
      new PointerEvent("pointermove", {
        ...base,
        clientX: x,
        clientY: y - box.height * 0.42,
      }),
    );
  }, pointerId);
}

async function stickRelease(page: Page, pointerId: number): Promise<void> {
  await page.evaluate((pointerId) => {
    const stick = document.querySelector<HTMLElement>("#touch-stick");
    if (!stick) throw new Error("Missing #touch-stick");
    stick.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId,
        pointerType: "touch",
        bubbles: true,
        cancelable: true,
      }),
    );
  }, pointerId);
}

test.describe("touch controls", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("held keys survive pause and modal clears", async ({ page }) => {
    const errors = watchErrors(page);
    await installKeyLog(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);

    await stickHold(page, 1);
    await expect.poll(async () => (await keyLog(page)).includes("down:KeyW:false")).toBe(true);
    const start = await position(page);
    await expect.poll(() => movedSince(page, start), { timeout: 20_000 }).toBeGreaterThan(0.5);

    // The pause menu clears the input mapper; resuming restores the held stick.
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.locator('.game-menu [data-action="resume"]').click();
    await expect(page.locator(".game-menu")).toBeHidden();
    await expect
      .poll(async () => (await keyLog(page)).some((entry) => entry === "down:KeyW:true"))
      .toBe(true);
    const resumed = await position(page);
    await expect.poll(() => movedSince(page, resumed), { timeout: 20_000 }).toBeGreaterThan(0.5);

    // The character wheel pauses and clears input the same way.
    await page.locator("#character-switch").click();
    await expect(page.locator("#character-wheel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#character-wheel")).toBeHidden();
    const afterWheel = await position(page);
    await expect.poll(() => movedSince(page, afterWheel), { timeout: 20_000 }).toBeGreaterThan(0.5);

    // A map-style dialog clears the game's keys while it is open; closing it
    // reasserts the held stick.
    await page.evaluate(() => {
      const root = document.createElement("div");
      root.className = "lisboa-ui";
      root.id = "fake-map-ui";
      const dialog = document.createElement("section");
      dialog.setAttribute("role", "dialog");
      root.append(dialog);
      document.body.append(root);
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" }));
    });
    await page.waitForTimeout(400);
    const stopped = await position(page);
    await page.waitForTimeout(600);
    expect(await movedSince(page, stopped)).toBeLessThan(0.1);
    await page.evaluate(() => document.querySelector("#fake-map-ui")?.remove());
    const afterMap = await position(page);
    await expect.poll(() => movedSince(page, afterMap), { timeout: 20_000 }).toBeGreaterThan(0.5);

    await stickRelease(page, 1);
    await expect.poll(async () => (await keyLog(page)).includes("up:KeyW")).toBe(true);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("overlapping pointers and controls keep a key held until all release", async ({ page }) => {
    const errors = watchErrors(page);
    await installKeyLog(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    const count = async (entry: string) =>
      (await keyLog(page)).filter((item) => item === entry).length;

    // Two pointers on the same move button.
    const forward = '#touch-move button[data-code="KeyW"]';
    await dispatchPointer(page, forward, "pointerdown", 11);
    await dispatchPointer(page, forward, "pointerdown", 12);
    expect(await count("down:KeyW:false")).toBe(1);
    await dispatchPointer(page, forward, "pointerup", 11);
    expect(await count("up:KeyW")).toBe(0);
    await dispatchPointer(page, forward, "pointerup", 12);
    expect(await count("up:KeyW")).toBe(1);

    // Stick and move button holding the same key.
    await stickHold(page, 21);
    expect(await count("down:KeyW:false")).toBe(2);
    await dispatchPointer(page, forward, "pointerdown", 22);
    expect(await count("down:KeyW:false")).toBe(2);
    await stickRelease(page, 21);
    expect(await count("up:KeyW")).toBe(1);
    await dispatchPointer(page, forward, "pointerup", 22);
    expect(await count("up:KeyW")).toBe(2);

    // Two pointers on the same hint cap. The fixture hints only offer E and G,
    // whose actions replace the hint row, so add a stable Space cap.
    await page.evaluate(() => {
      const controls = document.querySelector("#controls");
      if (!controls) throw new Error("Missing #controls");
      const cap = document.createElement("button");
      cap.type = "button";
      cap.className = "hint-cap";
      cap.dataset.key = "Space";
      const kbd = document.createElement("kbd");
      kbd.textContent = "Space";
      cap.append(kbd, " jump");
      controls.append(cap);
    });
    const cap = '#controls button.hint-cap[data-key="Space"]';
    await expect(page.locator(cap)).toBeVisible();
    await dispatchPointer(page, cap, "pointerdown", 31);
    await dispatchPointer(page, cap, "pointerdown", 32);
    expect(await count("down:Space:false")).toBe(1);
    await dispatchPointer(page, cap, "pointerup", 31);
    expect(await count("up:Space")).toBe(0);
    await dispatchPointer(page, cap, "pointerup", 32);
    expect(await count("up:Space")).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("MapUi fixture dialogs", () => {
  test("settings sheet refreshes aria-pressed and keeps focus", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/demo/ui.html");
    await expect(page.locator(".lisboa-ui")).toBeVisible();
    await page.locator('[data-demo="settings"]').click();
    const sheet = page.locator(".lisboa-sheet");
    await expect(sheet).toBeVisible();
    const pressed = (action: string, value: string) =>
      page
        .locator(`.lisboa-sheet [data-action="${action}"][data-value="${value}"]`)
        .getAttribute("aria-pressed");

    await page
      .locator('.lisboa-sheet [data-action="minimap-rotation"][data-value="north"]')
      .click();
    expect(await pressed("minimap-rotation", "north")).toBe("true");
    expect(await pressed("minimap-rotation", "heading")).toBe("false");
    expect(
      await page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset.value ?? null,
      ),
    ).toBe("north");

    await page.locator('.lisboa-sheet [data-action="theme"][data-value="dark"]').click();
    expect(await pressed("theme", "dark")).toBe("true");
    expect(await pressed("theme", "light")).toBe("false");
    await page.locator('.lisboa-sheet [data-action="units"][data-value="imperial"]').click();
    expect(await pressed("units", "imperial")).toBe("true");
    expect(await pressed("units", "metric")).toBe("false");
    const arrows = page.locator('.lisboa-sheet [data-action="toggle-arrows"]');
    expect(await arrows.getAttribute("aria-pressed")).toBe("true");
    await arrows.click();
    expect(
      await page
        .locator('.lisboa-sheet [data-action="toggle-arrows"]')
        .getAttribute("aria-pressed"),
    ).toBe("false");
    await page.locator('.lisboa-sheet [data-action="locale"][data-value="en"]').click();
    expect(await pressed("locale", "en")).toBe("true");
    expect(await pressed("locale", "pt-PT")).toBe("false");
    await expect(page.locator(".lisboa-ui")).toHaveAttribute("lang", "en");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("pointer-opened map, phone, pause and sheet dialogs trap Tab and leave focus to the game", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto("/demo/ui.html");
    await expect(page.locator(".lisboa-ui")).toBeVisible();
    const activeAction = () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.action ?? null);
    const activeDemo = () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.demo ?? null);
    const focusIsBody = () => page.evaluate(() => document.activeElement === document.body);

    await page.locator('[data-demo="map"]').click();
    const mapPanel = page.locator(".lisboa-map-panel");
    await expect(mapPanel).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.classList.contains("lisboa-map-panel")),
      )
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("zoom-out");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("plan-destination");
    await page.keyboard.press("Escape");
    await expect(mapPanel).toBeHidden();
    await expect.poll(focusIsBody).toBe(true);
    expect(await activeDemo()).toBeNull();

    await page.locator('[data-demo="phone"]').click();
    const phone = page.locator(".lisboa-phone");
    await expect(phone).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-phone")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("close-phone");
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() => document.activeElement?.classList.contains("lisboa-phone-home")),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(phone).toBeHidden();
    await expect.poll(focusIsBody).toBe(true);
    expect(await activeDemo()).toBeNull();

    await page.locator('[data-demo="pause"]').click();
    const pause = page.locator(".lisboa-pause");
    await expect(pause).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-pause")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("resume");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("open-credits");
    await page.keyboard.press("Escape");
    await expect(pause).toBeHidden();
    await expect.poll(focusIsBody).toBe(true);
    expect(await activeDemo()).toBeNull();

    await page.locator('[data-demo="settings"]').click();
    const sheet = page.locator(".lisboa-sheet");
    await expect(sheet).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-sheet")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("close-sheet");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("toggle-labels");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect.poll(focusIsBody).toBe(true);
    expect(await activeDemo()).toBeNull();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("keyboard-opened map, phone, pause and sheet dialogs restore focus to their triggers", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto("/demo/ui.html");
    await expect(page.locator(".lisboa-ui")).toBeVisible();
    const activeAction = () =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.action ?? null);
    const focusFromKeyboard = async (selector: string) => {
      await page.keyboard.press("Shift");
      await page.locator(selector).focus();
      expect(
        await page.evaluate(() => document.activeElement?.matches(":focus-visible") ?? false),
      ).toBe(true);
    };
    const trigger = (name: string) => page.locator(`[data-demo="${name}"]`);

    await focusFromKeyboard('[data-demo="map"]');
    await page.keyboard.press("Enter");
    const mapPanel = page.locator(".lisboa-map-panel");
    await expect(mapPanel).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.classList.contains("lisboa-map-panel")),
      )
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("zoom-out");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("plan-destination");
    await page.keyboard.press("Escape");
    await expect(mapPanel).toBeHidden();
    await expect(trigger("map")).toBeFocused();

    await focusFromKeyboard('[data-demo="phone"]');
    await page.keyboard.press("Enter");
    const phone = page.locator(".lisboa-phone");
    await expect(phone).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-phone")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("close-phone");
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() => document.activeElement?.classList.contains("lisboa-phone-home")),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(phone).toBeHidden();
    await expect(trigger("phone")).toBeFocused();

    await focusFromKeyboard('[data-demo="pause"]');
    await page.keyboard.press("Enter");
    const pause = page.locator(".lisboa-pause");
    await expect(pause).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-pause")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("resume");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("open-credits");
    await page.keyboard.press("Escape");
    await expect(pause).toBeHidden();
    await expect(trigger("pause")).toBeFocused();

    await focusFromKeyboard('[data-demo="settings"]');
    await page.keyboard.press("Enter");
    const sheet = page.locator(".lisboa-sheet");
    await expect(sheet).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.classList.contains("lisboa-sheet")))
      .toBe(true);
    await page.keyboard.press("Tab");
    expect(await activeAction()).toBe("close-sheet");
    await page.keyboard.press("Shift+Tab");
    expect(await activeAction()).toBe("toggle-labels");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(trigger("settings")).toBeFocused();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("pause menu and the HUD keyboard ring", () => {
  test("mouse-opened pause hands Tab to the wheel; keyboard-opened keeps the ring", async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    const game = page.locator("#game");

    await page.locator("#pause-toggle").click();
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "amelia", { timeout: 10_000 });
    await expect(game).toHaveAttribute("data-wheel", "closed");

    await page.keyboard.press("Shift");
    await page.locator("#pause-toggle").focus();
    expect(
      await page.evaluate(() => document.activeElement?.matches(":focus-visible") ?? false),
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.locator(".game-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".game-menu")).toBeHidden();
    await expect(page.locator("#pause-toggle")).toBeFocused();
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => Boolean(document.activeElement?.closest(".hud-secondary"))),
    ).toBe(true);
    await expect(game).toHaveAttribute("data-character", "amelia");
    await expect(game).toHaveAttribute("data-wheel", "closed");
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator("#pause-toggle")).toBeFocused();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("real Lisbon map focus", () => {
  test.skip(!hasLisbon, "Requires the local Lisbon build");

  test("keyboard-opened map restores the map button and ring; mouse-opened hands Tab to the wheel", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await bootGame(page, "/?world=lisbon&spot=arch&gfx=fast");
    await dismissOnboarding(page);
    const game = page.locator("#game");
    await expect(game).toHaveAttribute("data-world", "real", { timeout: 60_000 });
    await page.evaluate(() => {
      const qa = (window as unknown as { __lisboaQA?: { renderer?: { render: () => void } } })
        .__lisboaQA;
      if (qa?.renderer) qa.renderer.render = () => undefined;
    });
    const canvas = page.locator(".lisboa-map-canvas");

    await page.keyboard.press("Shift");
    await page.locator("#street-map").focus();
    expect(
      await page.evaluate(() => document.activeElement?.matches(":focus-visible") ?? false),
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(canvas).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(canvas).toBeHidden({ timeout: 15_000 });
    await expect(page.locator("#street-map")).toBeFocused();
    expect(
      await page.evaluate(() => document.activeElement?.matches(":focus-visible") ?? false),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await expect(game).toHaveAttribute("data-wheel", "closed");
    await expect(game).toHaveAttribute("data-character", "rui");
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "amelia", { timeout: 10_000 });

    await page.locator("#street-map").click();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(canvas).toBeHidden({ timeout: 15_000 });
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);
    await page.keyboard.press("Tab");
    await expect(game).toHaveAttribute("data-character", "ines", { timeout: 10_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("character wheel focus", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("moves focus into the wheel, traps Tab and restores focus on close", async ({ page }) => {
    const errors = watchErrors(page);
    await bootGame(page, "/?world=fixture");
    await dismissOnboarding(page);
    const activeCharacter = () =>
      page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset.character ?? null,
      );
    const trigger = page.locator("#character-switch");
    await trigger.focus();
    await page.keyboard.press("Enter");
    const wheel = page.locator("#character-wheel");
    await expect(wheel).toBeVisible();
    await expect.poll(activeCharacter).toBe("rui");

    await page.keyboard.press("Tab");
    expect(await activeCharacter()).toBe("amelia");
    await page.keyboard.press("Tab");
    expect(await activeCharacter()).toBe("ines");
    await page.keyboard.press("Tab");
    expect(await activeCharacter()).toBe("rui");
    await page.keyboard.press("Shift+Tab");
    expect(await activeCharacter()).toBe("ines");
    await page.keyboard.press("ArrowRight");
    expect(await activeCharacter()).toBe("rui");
    await page.keyboard.press("ArrowLeft");
    expect(await activeCharacter()).toBe("ines");

    await page.keyboard.press("Escape");
    await expect(wheel).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
