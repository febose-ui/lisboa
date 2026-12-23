import { el } from "../dom";

/** Heads-up display elements: minimap frame, GPS card, speed and status, mission card, hint. */
export function buildHud(options: { readonly minimapId?: string; readonly fixture?: boolean }) {
  const minimapFrame = el("div", "lisboa-minimap-frame");
  const minimapCanvas = el("canvas", "lisboa-minimap");
  minimapCanvas.id = options.minimapId ?? "minimap";
  minimapCanvas.dataset.role = "minimap";
  minimapCanvas.dataset.i18nAria = "minimap";
  const minimapMeta = el("div", "lisboa-minimap-meta");
  const minimapRouteText = el("span", undefined, "");
  const minimapClockText = el("span", undefined, "");
  minimapMeta.append(minimapRouteText, minimapClockText);
  minimapFrame.append(minimapCanvas, minimapMeta);

  const gpsCard = el("section", "lisboa-gps");
  const gpsMark = el("span", "lisboa-gps-mark");
  gpsMark.setAttribute("aria-hidden", "true");
  const gpsCopy = el("div", "lisboa-gps-copy");
  const gpsKicker = el("p", "lisboa-kicker", "GPS");
  const gpsTitle = el("p", "lisboa-gps-title", "");
  const gpsDetail = el("p", "lisboa-gps-detail", "");
  gpsCopy.append(gpsKicker, gpsTitle, gpsDetail);
  gpsCard.append(gpsMark, gpsCopy);

  const bottomLeft = el("div", "lisboa-bottom-left");
  const speedCard = el("div", "lisboa-speed-card");
  const speedValue = el("span", "lisboa-speed-value", "0");
  const speedUnit = el("span", "lisboa-speed-unit", "");
  speedCard.append(speedValue, speedUnit);
  const statusRow = el("div", "lisboa-status-row");
  const clockPill = el("span", "lisboa-pill", "");
  const moneyPill = el("span", "lisboa-pill", "");
  const healthWrap = el("span", "lisboa-health");
  healthWrap.setAttribute("role", "progressbar");
  healthWrap.setAttribute("aria-valuemin", "0");
  healthWrap.setAttribute("aria-valuemax", "100");
  healthWrap.dataset.i18nAria = "health";
  const healthBar = el("span");
  healthWrap.append(healthBar);
  statusRow.append(clockPill, moneyPill, healthWrap);
  bottomLeft.append(speedCard, statusRow);

  const missionCard = el("section", "lisboa-mission-card");
  const missionKicker = el("p", "lisboa-kicker");
  missionKicker.dataset.i18n = "mission";
  const missionText = el("p", "lisboa-mission-text", "");
  missionCard.append(missionKicker, missionText);

  const hint = el("p", "lisboa-hint");
  hint.dataset.i18n = "hint";

  const fixtureBadge = el("div", "lisboa-fixture-badge");
  const fixtureLabel = el("span");
  fixtureLabel.dataset.i18n = "fixtureBadge";
  const fixtureDot = el("span", "lisboa-fixture-dot");
  fixtureBadge.append(fixtureDot, fixtureLabel);
  fixtureBadge.hidden = !options.fixture;
  return {
    minimapFrame,
    minimapCanvas,
    minimapRouteText,
    minimapClockText,
    gpsCard,
    gpsTitle,
    gpsDetail,
    bottomLeft,
    speedValue,
    speedUnit,
    clockPill,
    moneyPill,
    healthWrap,
    healthBar,
    missionCard,
    missionText,
    hint,
    fixtureBadge,
  };
}
