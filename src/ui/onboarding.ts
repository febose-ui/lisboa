import { applyStaticLocale, currentLocale } from "./i18n";
import {
  dismissOnboarding,
  getPreferences,
  subscribePreferences,
  type UiPreferences,
} from "./preferences";
import type { Locale } from "./strings";
import type { UiStringKey } from "./strings";

export interface OnboardingTopic {
  readonly id: string;
  readonly badge: string;
  readonly titleKey: UiStringKey;
  readonly bodyKey: UiStringKey;
}

export const ONBOARDING_TOPICS: readonly OnboardingTopic[] = [
  { id: "walk", badge: "WASD", titleKey: "onboardingWalkTitle", bodyKey: "onboardingWalkBody" },
  { id: "drive", badge: "E", titleKey: "onboardingDriveTitle", bodyKey: "onboardingDriveBody" },
  {
    id: "missions",
    badge: "★",
    titleKey: "onboardingMissionsTitle",
    bodyKey: "onboardingMissionsBody",
  },
  { id: "map", badge: "M", titleKey: "onboardingMapTitle", bodyKey: "onboardingMapBody" },
  { id: "radio", badge: "FM", titleKey: "onboardingRadioTitle", bodyKey: "onboardingRadioBody" },
  { id: "leash", badge: "G", titleKey: "onboardingLeashTitle", bodyKey: "onboardingLeashBody" },
  { id: "photo", badge: "F9", titleKey: "onboardingPhotoTitle", bodyKey: "onboardingPhotoBody" },
  { id: "pause", badge: "Esc", titleKey: "onboardingPauseTitle", bodyKey: "onboardingPauseBody" },
];

export function shouldShowOnboarding(preferences: UiPreferences): boolean {
  return !preferences.onboardingDismissed;
}

export interface OnboardingOptions {
  readonly host?: HTMLElement;
  readonly locale?: () => Locale;
  readonly onDismiss?: () => void;
  readonly onOpenControls?: () => void;
}

export interface OnboardingHandle {
  readonly element: HTMLElement;
  show(force?: boolean): void;
  dismiss(): void;
  isOpen(): boolean;
  dispose(): void;
}

export function createOnboarding(options: OnboardingOptions = {}): OnboardingHandle {
  const host = options.host ?? document.body;
  const locale = options.locale ?? currentLocale;
  const root = document.createElement("div");
  root.className = "onboarding";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "onboarding-title");

  const card = document.createElement("div");
  card.className = "onboarding-card";
  card.tabIndex = -1;

  const header = document.createElement("header");
  header.className = "onboarding-head";
  const heading = document.createElement("div");
  const kicker = document.createElement("p");
  kicker.className = "onboarding-kicker";
  kicker.textContent = "LISBOA";
  const title = document.createElement("h2");
  title.id = "onboarding-title";
  title.dataset.i18n = "onboardingTitle";
  const subtitle = document.createElement("p");
  subtitle.className = "onboarding-subtitle";
  subtitle.dataset.i18n = "onboardingSubtitle";
  heading.append(kicker, title, subtitle);
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "onboarding-close";
  skip.dataset.action = "skip";
  skip.dataset.i18nAria = "onboardingSkip";
  skip.textContent = "×";
  header.append(heading, skip);

  const topics = document.createElement("ul");
  topics.className = "onboarding-topics";
  for (const topic of ONBOARDING_TOPICS) {
    const item = document.createElement("li");
    item.dataset.topic = topic.id;
    const badge = document.createElement("span");
    badge.className = "onboarding-badge";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = topic.badge;
    const copy = document.createElement("div");
    const heading3 = document.createElement("h3");
    heading3.dataset.i18n = topic.titleKey;
    const body = document.createElement("p");
    body.dataset.i18n = topic.bodyKey;
    copy.append(heading3, body);
    item.append(badge, copy);
    topics.append(item);
  }

  const touchNote = document.createElement("p");
  touchNote.className = "onboarding-touch";
  touchNote.dataset.i18n = "onboardingTouchNote";

  const actions = document.createElement("footer");
  actions.className = "onboarding-actions";
  const controlsButton = document.createElement("button");
  controlsButton.type = "button";
  controlsButton.className = "onboarding-btn ghost";
  controlsButton.dataset.action = "controls";
  controlsButton.dataset.i18n = "controls";
  const gotIt = document.createElement("button");
  gotIt.type = "button";
  gotIt.className = "onboarding-btn primary";
  gotIt.dataset.action = "dismiss";
  gotIt.dataset.i18n = "onboardingGotIt";
  actions.append(controlsButton, gotIt);

  card.append(header, topics, touchNote, actions);
  root.append(card);
  host.append(root);

  const applyLocale = (): void => applyStaticLocale(root, locale());
  applyLocale();
  const unsubscribe = subscribePreferences((preferences) => {
    applyLocale();
    if (preferences.locale) root.lang = preferences.locale;
  });

  let open = false;
  let previousFocus: HTMLElement | null = null;

  const focusable = (): HTMLElement[] =>
    [
      ...card.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]"),
    ].filter((node) => !node.hasAttribute("disabled") && node.tabIndex >= 0);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!open) return;
    if (event.key === "Tab") {
      const items = focusable();
      event.preventDefault();
      event.stopImmediatePropagation();
      if (items.length === 0) {
        card.focus({ preventScroll: true });
        return;
      }
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey
        ? current <= 0
          ? items.length - 1
          : current - 1
        : current === -1 || current >= items.length - 1
          ? 0
          : current + 1;
      items[next]!.focus({ preventScroll: true });
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (["Shift", "Control", "Alt", "Meta", "CapsLock", "AltGraph"].includes(event.key)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      dismiss();
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest("button") &&
      (event.key === "Enter" || event.key === " ")
    ) {
      return;
    }
    dismiss();
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!open) return;
    if (event.target instanceof Node && card.contains(event.target)) return;
    dismiss();
  };

  const attach = (): void => {
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
  };
  const detach = (): void => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
  };

  const dismiss = (): void => {
    if (!open) return;
    open = false;
    root.hidden = true;
    document.body.classList.remove("onboarding-open");
    detach();
    dismissOnboarding();
    if (previousFocus && card.contains(document.activeElement)) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
    options.onDismiss?.();
  };

  const show = (force = false): void => {
    if (!force && !shouldShowOnboarding(getPreferences())) return;
    if (open) return;
    open = true;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    applyLocale();
    root.hidden = false;
    document.body.classList.add("onboarding-open");
    attach();
    requestAnimationFrame(() => {
      if (open) gotIt.focus({ preventScroll: true });
    });
  };

  const onClick = (event: MouseEvent): void => {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === "controls") {
      dismiss();
      options.onOpenControls?.();
    } else if (action === "dismiss" || action === "skip") {
      dismiss();
    }
  };
  root.addEventListener("click", onClick);

  return {
    element: root,
    show,
    dismiss,
    isOpen: () => open,
    dispose() {
      detach();
      unsubscribe();
      root.removeEventListener("click", onClick);
      root.remove();
      document.body.classList.remove("onboarding-open");
    },
  };
}
