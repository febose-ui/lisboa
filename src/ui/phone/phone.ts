import { CONTRACT_VERSION, type Vec2 } from "../../contracts";
import { el, uiButton } from "../dom";
import { planarDistance } from "../route";
import {
  formatClock,
  formatDistance,
  type Locale,
  type StringVars,
  type UiStringKey,
} from "../strings";
import type { MapDestination, PhoneMessage, SpeedUnits } from "../types";

export interface PhoneAction {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  run(): void;
}

export type PhoneTab = "gps" | "messages" | "about";

export const PHONE_TABS: readonly { readonly id: PhoneTab; readonly key: UiStringKey }[] = [
  { id: "gps", key: "phoneGps" },
  { id: "messages", key: "phoneMessages" },
  { id: "about", key: "phoneAbout" },
];

export function isPhoneTab(value: unknown): value is PhoneTab {
  return PHONE_TABS.some((tab) => tab.id === value);
}

/** Short label for a GPS destination's kind. */
export function destinationKindKey(kind: MapDestination["kind"]): UiStringKey | undefined {
  return kind === "mission" ? "mission" : kind === "service" ? "roadService" : undefined;
}

export interface PhoneView {
  readonly clock: HTMLElement;
  readonly tabs: HTMLElement;
  readonly body: HTMLElement;
}

export interface PhoneState {
  readonly tab: PhoneTab;
  readonly locale: Locale;
  readonly units: SpeedUnits;
  readonly clockHours: number;
  readonly player: Vec2 | null;
  readonly destinations: readonly MapDestination[];
  readonly messages: readonly PhoneMessage[];
  readonly actions: readonly PhoneAction[];
  readonly fixture: boolean;
  t(key: UiStringKey, vars?: StringVars): string;
  /** Close the phone before a contact action runs. */
  close(): void;
}

/** The phone overlay: GPS destinations and contacts, messages, about. */
export function renderPhone(view: PhoneView, state: PhoneState): void {
  const { t, locale } = state;
  view.clock.textContent = formatClock(state.clockHours);
  view.tabs.replaceChildren();
  for (const tab of PHONE_TABS) {
    const button = el("button", "lisboa-phone-tab", t(tab.key));
    button.type = "button";
    button.dataset.action = "phone-tab";
    button.dataset.tab = tab.id;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(state.tab === tab.id));
    view.tabs.append(button);
  }
  view.body.replaceChildren();
  const section = el("section", "lisboa-phone-sec");

  if (state.tab === "gps") {
    for (const action of state.actions) {
      const button = el("button", "lisboa-dest");
      button.type = "button";
      button.dataset.contact = action.id;
      const copy = el("div");
      copy.append(el("strong", undefined, action.label), el("span", undefined, action.detail));
      button.append(copy);
      button.addEventListener("click", () => {
        state.close();
        action.run();
      });
      section.append(button);
    }
    section.append(el("h3", undefined, t("phoneGps")));
    if (state.destinations.length === 0) section.append(el("p", "lisboa-small", t("gpsIdle")));
    for (const destination of state.destinations) {
      const button = el("button", "lisboa-dest");
      button.type = "button";
      button.dataset.action = "plan-destination";
      button.dataset.id = destination.id;
      const copy = el("div");
      const kind = destinationKindKey(destination.kind);
      copy.append(
        el("strong", undefined, destination.label[locale]),
        el("span", undefined, kind ? t(kind) : "GPS"),
      );
      const distance =
        state.player !== null
          ? formatDistance(planarDistance(state.player, destination.position), locale, state.units)
          : "";
      button.append(copy, el("span", "lisboa-dest-distance", distance));
      section.append(button);
    }
  } else if (state.tab === "messages") {
    section.append(el("h3", undefined, t("phoneMessages")));
    if (state.messages.length === 0) section.append(el("p", "lisboa-small", t("messagesEmpty")));
    for (const message of state.messages) {
      const card = el("article", "lisboa-message");
      const header = el("header");
      header.append(
        el("strong", undefined, message.from[locale]),
        el("time", undefined, message.time),
      );
      card.append(header, el("p", undefined, message.body[locale]));
      section.append(card);
    }
  } else {
    section.append(el("h3", undefined, t("phoneAbout")));
    if (state.fixture) section.append(el("p", "lisboa-small", t("fixtureNotice")));
    section.append(el("p", "lisboa-small", `LISBOA · ${t("contract")} ${CONTRACT_VERSION}`));
    const creditsButton = uiButton(t("credits"), "phone-credits");
    creditsButton.style.marginTop = "10px";
    section.append(creditsButton);
  }
  view.body.append(section);
}
