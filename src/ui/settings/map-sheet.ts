import { CONTRACT_VERSION, type GeoSource } from "../../contracts";
import { el, uiButton } from "../dom";
import type { Locale, StringVars, UiStringKey } from "../strings";
import type { MapSettings } from "../types";

type Translate = (key: UiStringKey, vars?: StringVars) => string;

export interface SegmentEntry {
  readonly value: string;
  readonly text: string;
  readonly selected: boolean;
  readonly action: string;
}

/** A labelled row of pressed-state buttons. */
export function segmented(label: string, entries: readonly SegmentEntry[]): HTMLElement {
  const field = el("div", "lisboa-field");
  field.append(el("span", "lisboa-field-label", label));
  const row = el("div", "lisboa-seg");
  for (const entry of entries) {
    const button = uiButton(entry.text, entry.action);
    button.dataset.value = entry.value;
    button.setAttribute("aria-pressed", String(entry.selected));
    row.append(button);
  }
  field.append(row);
  return field;
}

/** The map overlay's own settings sheet: language, minimap, style, units. */
export function renderMapSettings(
  body: HTMLElement,
  state: { readonly locale: Locale; readonly settings: MapSettings; readonly t: Translate },
): void {
  const { locale, settings, t } = state;
  const choice = (value: string, text: string, selected: boolean, action: string) => ({
    value,
    text,
    selected,
    action,
  });
  const language = segmented(t("language"), [
    choice("pt-PT", "Português", locale === "pt-PT", "locale"),
    choice("en", "English", locale === "en", "locale"),
  ]);
  language.querySelectorAll<HTMLElement>("[data-value]").forEach((node) => {
    node.dataset.locale = node.dataset.value;
  });
  const rotation = segmented(t("minimapRotation"), [
    choice("north", t("northUp"), settings.minimap === "north", "minimap-rotation"),
    choice("heading", t("headingUp"), settings.minimap === "heading", "minimap-rotation"),
  ]);
  const theme = segmented(t("mapStyle"), [
    choice("light", t("styleLight"), settings.theme === "light", "theme"),
    choice("dark", t("styleDark"), settings.theme === "dark", "theme"),
  ]);
  const units = segmented(t("units"), [
    choice("metric", t("metric"), settings.units === "metric", "units"),
    choice("imperial", t("imperial"), settings.units === "imperial", "units"),
  ]);
  const toggles = el("div", "lisboa-field");
  toggles.append(el("span", "lisboa-field-label", t("map")));
  const toggleRow = el("div", "lisboa-seg");
  const arrows = uiButton(t("showArrows"), "toggle-arrows");
  arrows.setAttribute("aria-pressed", String(settings.oneWayArrows));
  const labels = uiButton(t("showLabels"), "toggle-labels");
  labels.setAttribute("aria-pressed", String(settings.labels));
  toggleRow.append(arrows, labels);
  toggles.append(toggleRow);
  body.append(language, rotation, theme, units, toggles);
}

/** Manifest-driven data credits, rendered verbatim from `ChunkManifest.sources`. */
export function renderCredits(
  body: HTMLElement,
  state: {
    readonly sources: readonly GeoSource[];
    readonly fixture: boolean;
    readonly t: Translate;
  },
): void {
  const { t } = state;
  const wrapper = el("div", "lisboa-credits");
  wrapper.append(el("p", "lisboa-small", t("creditsIntro")));
  wrapper.append(el("h3", undefined, t("dataSources")));
  if (state.sources.length === 0) {
    wrapper.append(el("p", "lisboa-small", t("attributionFallback")));
  } else {
    const list = el("ul");
    for (const source of state.sources) {
      const item = el("li");
      if (source.url) {
        const link = el("a", undefined, source.name);
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noreferrer noopener";
        item.append(link);
      } else {
        item.append(el("strong", undefined, source.name));
      }
      item.append(el("p", "lisboa-credit-line", source.attribution));
      item.append(el("p", "lisboa-credit-line", t("sourceLicence", { licence: source.license })));
      if (source.version)
        item.append(el("p", "lisboa-credit-line", t("sourceVersion", { version: source.version })));
      list.append(item);
    }
    wrapper.append(list);
  }
  wrapper.append(el("h3", undefined, t("gameAssets")));
  wrapper.append(el("p", "lisboa-small", t("gameAssetsValue")));
  wrapper.append(el("h3", undefined, t("contract")));
  wrapper.append(el("p", "lisboa-small", `${CONTRACT_VERSION} · LISBOA`));
  if (state.fixture) wrapper.append(el("p", "lisboa-fixture-notice", t("fixtureNotice")));
  body.append(wrapper);
}
