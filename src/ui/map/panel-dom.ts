import { el, uiButton } from "../dom";

/** Full-screen road map dialog: header actions, canvas stage, scale bar, legend. */
export function buildMapPanel() {
  const mapOverlay = el("div", "lisboa-map-overlay");
  mapOverlay.hidden = true;
  const mapPanel = el("section", "lisboa-map-panel");
  mapPanel.tabIndex = -1;
  mapPanel.setAttribute("role", "dialog");
  mapPanel.setAttribute("aria-modal", "true");
  mapPanel.setAttribute("aria-labelledby", "lisboa-map-title");
  const mapHeader = el("header", "lisboa-map-head");
  const mapHeading = el("div");
  const mapKicker = el("p", "lisboa-kicker", "GPS");
  const mapTitle = el("h2", undefined, "");
  mapTitle.id = "lisboa-map-title";
  mapTitle.dataset.i18n = "mapTitle";
  mapHeading.append(mapKicker, mapTitle);
  const mapActions = el("div", "lisboa-map-actions");
  const zoomOut = uiButton("−", "zoom-out", "lisboa-icon-btn");
  zoomOut.dataset.i18nAria = "zoomOut";
  const zoomIn = uiButton("+", "zoom-in", "lisboa-icon-btn");
  zoomIn.dataset.i18nAria = "zoomIn";
  const resetViewButton = uiButton("", "reset-view", "lisboa-btn lisboa-btn-ghost");
  resetViewButton.dataset.i18n = "resetView";
  const closeMapButton = uiButton("", "close-map", "lisboa-btn lisboa-btn-primary");
  closeMapButton.dataset.i18n = "close";
  const travel = uiButton("", "travel", "lisboa-btn");
  travel.hidden = true;
  mapActions.append(zoomOut, zoomIn, resetViewButton, travel, closeMapButton);
  mapHeader.append(mapHeading, mapActions);
  const mapStage = el("div", "lisboa-map-stage");
  const mapCanvas = el("canvas", "lisboa-map-canvas");
  mapCanvas.dataset.i18nAria = "mapTitle";
  const scaleBar = el("div", "lisboa-scale-bar");
  const scaleLine = el("span", "lisboa-scale-line");
  const scaleText = el("span", undefined, "");
  scaleBar.append(scaleText, scaleLine);
  const mapPlace = el("div", "lisboa-map-place");
  mapPlace.hidden = true;
  const missionPin = uiButton("", "mission-route", "lisboa-mission-pin");
  missionPin.hidden = true;
  mapStage.append(mapCanvas, missionPin, scaleBar, mapPlace);
  const mapFoot = el("footer", "lisboa-map-foot");
  const legend = el("div", "lisboa-legend");
  const mapHint = el("p", "lisboa-map-hint");
  mapHint.dataset.i18n = document.body.classList.contains("touch") ? "mapHintTouch" : "mapHint";
  mapFoot.append(legend, mapHint);
  mapPanel.append(mapHeader, mapStage, mapFoot);
  mapOverlay.append(mapPanel);
  return {
    travel,
    mapOverlay,
    mapPanel,
    mapStage,
    mapCanvas,
    scaleLine,
    scaleText,
    mapPlace,
    missionPin,
    legend,
  };
}
