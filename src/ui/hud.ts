import { CREDIT_ENTRIES } from "./credits";
import { currentLocale, installI18n, t, translateDynamic } from "./i18n";
import { setPreferences, subscribePreferences, type WeatherKind } from "./preferences";

installI18n();

const tools = document.querySelector<HTMLElement>(".hud-secondary")!;
const credits = document.querySelector<HTMLDetailsElement>("#credits")!;
const cleanView = document.querySelector<HTMLButtonElement>("#clean-view")!;
const cleanViewLabel = cleanView.querySelector<HTMLElement>("[data-i18n]");

function renderStaticCredits() {
  const host = document.querySelector<HTMLElement>("#credit-static");
  if (!host) return;
  host.replaceChildren();
  for (const entry of CREDIT_ENTRIES) {
    const line = document.createElement("p");
    line.textContent = `${t(entry.nameKey)} — ${t(entry.valueKey)} (${t(entry.licenceKey)})`;
    host.append(line);
  }
}
renderStaticCredits();

const wanted = document.querySelector<HTMLElement>("#wanted");
function syncWantedLabel() {
  if (!wanted) return;
  const level = Number(wanted.dataset.level ?? 0);
  wanted.setAttribute("aria-label", level > 0 ? t("hudWanted", { level }) : t("hudWantedLabel"));
}
syncWantedLabel();

// The scene selects in the toolbar drive the game loop directly (main.ts), so
// the HUD layer remembers the choice; the pause menu restores it on boot.
const timeMode = document.querySelector<HTMLSelectElement>("#time-mode");
timeMode?.addEventListener("change", () => {
  const hours = Number(timeMode.value);
  if (Number.isFinite(hours) && hours >= 0 && hours < 24) setPreferences({ timeOfDay: hours });
});
const weatherMode = document.querySelector<HTMLSelectElement>("#weather-mode");
weatherMode?.addEventListener("change", () => {
  const kind = (["clear", "cloudy", "rain", "fog"] as const).find(
    (option): option is WeatherKind => option === weatherMode.value,
  );
  if (kind) setPreferences({ weather: kind });
});

const touchStyles = document.createElement("style");
touchStyles.textContent = `
.controls > button.hint-cap {
  appearance: none;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  padding: 0;
  margin: 0;
  cursor: pointer;
  white-space: nowrap;
}
.touch .controls > button.hint-cap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  background: var(--ink);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 13px;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}
.touch .controls > button.hint-cap:active {
  background: #2b4c5c;
}
.touch .controls > button.hint-cap::first-letter {
  text-transform: uppercase;
}
.touch .controls > button.hint-cap:is([data-key="WASD"], [data-key="Shift"], [data-key="Drag"], [data-key="M"]) {
  display: none;
}
.touch-move {
  position: absolute;
  z-index: 3;
  left: calc(20px + env(safe-area-inset-left));
  bottom: calc(180px + env(safe-area-inset-bottom));
  display: grid;
  grid-template-columns: repeat(3, 44px);
  grid-template-rows: repeat(2, 44px);
  gap: 4px;
  opacity: 0;
  pointer-events: none;
}
.touch-move:focus-within {
  opacity: 1;
  pointer-events: auto;
}
.touch-move button {
  appearance: none;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--ink);
  color: var(--paper);
  font: 600 16px/1 system-ui, sans-serif;
  cursor: pointer;
}
.touch-move button:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 2px;
}
`;
document.head.append(touchStyles);

function closePanels() {
  credits.open = false;
  tools.querySelectorAll("details").forEach((panel) => (panel.open = false));
}

function syncCleanViewLabel() {
  const clean = document.body.classList.contains("clean-view");
  cleanView.setAttribute("aria-pressed", String(clean));
  if (cleanViewLabel) {
    cleanViewLabel.dataset.i18n = clean ? "hudShowHud" : "hudCleanView";
    cleanViewLabel.textContent = t(clean ? "hudShowHud" : "hudCleanView");
  }
}

function toggleHud() {
  closePanels();
  document.body.classList.toggle("clean-view");
  syncCleanViewLabel();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

cleanView.addEventListener("click", toggleHud);
document.addEventListener("pointerdown", (event) => {
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest(".hud-secondary details, #credits")) closePanels();
});
const modalOpen = () =>
  Boolean(
    document.querySelector(
      ".game-menu:not([hidden]), .onboarding:not([hidden]), .lisboa-ui [role=dialog]:not([hidden])",
    ),
  );
const typingIn = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(target.closest("input, select, textarea, [contenteditable]"));

// Tab is the character wheel key in play, so the HUD controls form their own
// keyboard ring: Tab and Shift+Tab walk them instead of opening the wheel.
const RING_SELECTOR = [
  ".hud-secondary button",
  ".hud-secondary summary",
  ".hud-secondary select",
  "#credits summary",
  "#credits a[href]",
  "#street-map",
  "#character-switch",
  "#touch-move button",
].join(", ");

function ringItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(RING_SELECTOR)].filter(
    (node) =>
      !node.hasAttribute("disabled") &&
      !node.closest("[hidden]") &&
      node.tabIndex >= 0 &&
      node.getClientRects().length > 0,
  );
}

function toggleMissions(): void {
  const panel = document.querySelector<HTMLDetailsElement>("#mission-panel");
  if (!panel || panel.hidden || modalOpen()) return;
  credits.open = false;
  tools.querySelectorAll("details").forEach((details) => {
    if (details !== panel) details.open = false;
  });
  panel.open = !panel.open;
  if (panel.open) panel.querySelector<HTMLElement>("#mission-list")?.focus({ preventScroll: true });
}

window.addEventListener(
  "keydown",
  (event) => {
    if (event.code === "F2") {
      event.preventDefault();
      if (!event.repeat) toggleHud();
    }
    if (event.code === "KeyJ" && !event.repeat) {
      if (typingIn(event.target)) return;
      event.preventDefault();
      toggleMissions();
    }
    if (event.code === "Escape" && (credits.open || tools.querySelector("details[open]"))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePanels();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    if (event.key === "Tab" && !modalOpen()) {
      const target = event.target;
      const active = document.activeElement;
      const inRing =
        target instanceof Element &&
        active instanceof HTMLElement &&
        // A pointer-focused button hands Tab back to the game (character wheel).
        active.matches(":focus-visible") &&
        Boolean(
          target.closest(".hud-secondary, #credits, #street-map, #character-switch, #touch-move"),
        );
      if (!inRing) return;
      const items = ringItems();
      event.preventDefault();
      event.stopImmediatePropagation();
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      if (current === -1) {
        (event.shiftKey ? items[items.length - 1]! : items[0]!).focus({ preventScroll: true });
        return;
      }
      const next = current + (event.shiftKey ? -1 : 1);
      if (next < 0 || next >= items.length) {
        // Stepping past either end hands the keyboard back to the game, so the
        // next Tab opens the character wheel again.
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      items[next]!.focus({ preventScroll: true });
    }
  },
  true,
);

// The game updates the action labels as the camera and audio state change.
const titleTargets = (): HTMLElement[] => [
  ...tools.querySelectorAll<HTMLElement>(
    ":scope > button, :scope > details > summary, #sound-controls > button",
  ),
];
const observedTitles = new WeakSet<HTMLElement>();
function updateTitle(action: HTMLElement) {
  const title = translateDynamic(action.textContent ?? "", currentLocale()).trim();
  if (action.title !== title) action.title = title;
}
function updateTitles() {
  for (const action of titleTargets()) updateTitle(action);
}
function observeTitle(action: HTMLElement) {
  if (observedTitles.has(action)) return;
  observedTitles.add(action);
  new MutationObserver(() => updateTitle(action)).observe(action, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}
for (const action of titleTargets()) observeTitle(action);
new MutationObserver(() => {
  for (const action of titleTargets()) {
    observeTitle(action);
    updateTitle(action);
  }
}).observe(tools.querySelector("#sound-controls") ?? tools, { childList: true });
updateTitles();
subscribePreferences(() => {
  updateTitles();
  syncCleanViewLabel();
  renderStaticCredits();
  syncWantedLabel();
});

// A pointer click on a toolbar control should not capture the next jump or
// brake. Preserve normal focus behaviour for keyboard navigation.
tools.addEventListener("click", (event) => {
  if (event.detail && event.target instanceof Element)
    event.target.closest<HTMLElement>("button,summary")?.blur();
});

// A choice made with the pointer hands the keyboard back to the game. Someone
// stepping through the options with the keyboard keeps their place.
let pointedAt: EventTarget | null = null;
tools.addEventListener("pointerdown", (event) => (pointedAt = event.target));
tools.addEventListener("keydown", () => (pointedAt = null));
tools.addEventListener("change", (event) => {
  if (event.target instanceof HTMLSelectElement && event.target === pointedAt) event.target.blur();
});

// Keep camera drags separate from taps to restore the HUD.
let tap: PointerEvent | undefined;
document.addEventListener("pointerdown", (event) => {
  tap =
    document.body.classList.contains("clean-view") &&
    event.target instanceof HTMLCanvasElement &&
    event.target.parentElement?.id === "game"
      ? event
      : undefined;
});
document.addEventListener("pointerup", (event) => {
  if (
    tap?.pointerId === event.pointerId &&
    Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY) < 6 &&
    document.body.classList.contains("clean-view")
  )
    toggleHud();
  tap = undefined;
});
