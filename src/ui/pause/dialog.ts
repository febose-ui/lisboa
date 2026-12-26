import { el, uiButton } from "../dom";

/** Pause dialog with resume, map, settings and credits actions. */
export function buildPauseDialog() {
  const pauseOverlay = el("div", "lisboa-modal");
  pauseOverlay.hidden = true;
  const pauseDialog = el("section", "lisboa-dialog lisboa-pause");
  pauseDialog.tabIndex = -1;
  pauseDialog.setAttribute("role", "dialog");
  pauseDialog.setAttribute("aria-modal", "true");
  const pauseKicker = el("p", "lisboa-kicker", "LISBOA");
  const pauseTitle = el("h2");
  pauseTitle.dataset.i18n = "pause";
  const pauseSubtitle = el("p", "lisboa-muted");
  pauseSubtitle.dataset.i18n = "pauseSubtitle";
  const pauseMenu = el("div", "lisboa-menu");
  const resumeButton = uiButton("", "resume", "lisboa-btn lisboa-btn-primary");
  resumeButton.dataset.i18n = "resume";
  const pauseMapButton = uiButton("", "open-map");
  pauseMapButton.dataset.i18n = "map";
  const pauseSettingsButton = uiButton("", "open-settings");
  pauseSettingsButton.dataset.i18n = "settings";
  const pauseCreditsButton = uiButton("", "open-credits");
  pauseCreditsButton.dataset.i18n = "credits";
  pauseMenu.append(resumeButton, pauseMapButton, pauseSettingsButton, pauseCreditsButton);
  const pauseHint = el("p", "lisboa-small");
  pauseHint.dataset.i18n = "hint";
  pauseDialog.append(pauseKicker, pauseTitle, pauseSubtitle, pauseMenu, pauseHint);
  pauseOverlay.append(pauseDialog);
  return { pauseOverlay, pauseHint, pauseDialog };
}
