import { currentLocale, installI18n, t, translateDynamic } from "./i18n";
import { subscribePreferences } from "./preferences";

installI18n();

const tools = document.querySelector<HTMLElement>(".hud-secondary")!;
const credits = document.querySelector<HTMLDetailsElement>("#credits")!;
const cleanView = document.querySelector<HTMLButtonElement>("#clean-view")!;
const cleanViewLabel = cleanView.querySelector<HTMLElement>("[data-i18n]");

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
window.addEventListener(
  "keydown",
  (event) => {
    if (event.code === "F2") {
      event.preventDefault();
      if (!event.repeat) toggleHud();
    }
    if (event.code === "Escape" && (credits.open || tools.querySelector("details[open]"))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePanels();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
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
