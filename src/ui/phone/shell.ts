import { el, uiButton } from "../dom";

/** Phone dialog frame; renderPhone (phone.ts) fills the tabs and body. */
export function buildPhoneShell() {
  const phoneOverlay = el("div", "lisboa-modal");
  phoneOverlay.hidden = true;
  const phone = el("section", "lisboa-phone");
  phone.tabIndex = -1;
  phone.setAttribute("role", "dialog");
  phone.setAttribute("aria-modal", "true");
  phone.setAttribute("aria-labelledby", "lisboa-phone-title");
  const phoneTop = el("div", "lisboa-phone-top");
  const phoneClock = el("span", "lisboa-phone-time", "");
  const notch = el("span", "lisboa-phone-notch");
  const battery = el("span", "lisboa-phone-battery", "100%");
  phoneTop.append(phoneClock, notch, battery);
  const phoneHeader = el("header", "lisboa-phone-head");
  const phoneTitle = el("h2", undefined, "");
  phoneTitle.id = "lisboa-phone-title";
  phoneTitle.dataset.i18n = "phoneTitle";
  const closePhoneButton = uiButton("×", "close-phone", "lisboa-phone-close");
  closePhoneButton.dataset.i18nAria = "close";
  phoneHeader.append(phoneTitle, closePhoneButton);
  const phoneTabs = el("nav", "lisboa-phone-tabs");
  phoneTabs.dataset.i18nAria = "phoneTitle";
  const phoneBody = el("div", "lisboa-phone-body");
  const phoneHome = uiButton("", "close-phone", "lisboa-phone-home");
  phoneHome.dataset.i18nAria = "closePanel";
  phone.append(phoneTop, phoneHeader, phoneTabs, phoneBody, phoneHome);
  phoneOverlay.append(phone);
  return { phoneOverlay, phone, phoneClock, phoneTabs, phoneBody };
}
