/** Original inline SVG pictogram set: 24 px grid, 1.75 px stroke, round joins. */
export const UI_ICON_NAMES = [
  "wanted-star",
  "car",
  "on-foot",
  "map-pin",
  "route-arrow",
  "health",
  "stamina",
  "money",
  "phone",
  "camera",
  "radio",
  "headlights",
  "handbrake",
  "horn",
  "settings",
  "audio",
  "language",
  "accessibility",
  "pause",
  "play",
  "close",
  "back",
  "check",
  "warning",
  "gamepad",
  "keyboard",
] as const;
export type UiIconName = (typeof UI_ICON_NAMES)[number];

const PATHS: Record<UiIconName, string> = {
  "wanted-star":
    '<path d="m12 3.2 2.55 5.2 5.75.82-4.18 4.04 1 5.72L12 16.3l-5.12 2.68 1-5.72-4.18-4.04 5.75-.82z"/>',
  car: '<path d="M4.4 12.2 6.1 7.4A2.2 2.2 0 0 1 8.2 5.9h7.6a2.2 2.2 0 0 1 2.1 1.5l1.7 4.8m-14.2 0h13.2a2 2 0 0 1 2 2v3h-2.7m-12.9 0H2.4v-3a2 2 0 0 1 2-2Zm2.8 5a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Zm9.6 0a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z"/>',
  "on-foot":
    '<path d="M12.9 4.4a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Zm-2.1 4.1-2.5 5.2 2 1.8-.6 5.1m1-7.2 3.2 2.6 4.1.8m-5.7-2.2-1.6-2.1-4.3.8-2.1 3.5m7-2.5 1.5-2.5c.7-1 2-1.3 3-.7l2.5 1.7 2.4-.4"/>',
  "map-pin":
    '<path d="M12 21s6.5-5.7 6.5-11A6.5 6.5 0 0 0 12 3.5 6.5 6.5 0 0 0 5.5 10c0 5.3 6.5 11 6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
  "route-arrow":
    '<path d="M4 19c4.6 0 4.6-5 9-5s3.5 2.5 7 2.5m0 0-2.4-2.4M20 16.5l-2.4 2.4M7 8.5A2.5 2.5 0 1 0 7 3.5a2.5 2.5 0 0 0 0 5Z"/>',
  health:
    '<path d="M12 20s-8-4.7-8-10.4C4 6.5 6 4.5 8.5 4.5c1.5 0 2.8.8 3.5 2 .7-1.2 2-2 3.5-2C18 4.5 20 6.5 20 9.6c0 5.7-8 10.4-8 10.4Z"/>',
  stamina: '<path d="M13 2 5 13.5h5L9.5 22 19 9.8h-5.5z"/>',
  money: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 9.5h7m-7 5h7M12 6.8v10.4"/>',
  phone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.1"/><path d="M10.7 18.7h2.6"/>',
  camera:
    '<path d="M4 8.2h3l1.5-2.5h7L17 8.2h3a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8.2Z"/><circle cx="12" cy="13.6" r="3.3"/>',
  radio:
    '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="m6 8 10-5M8 13h.1M12 13h.1M16 13h.1M6.5 16.5h11"/>',
  headlights: '<path d="M10 5.5a7 7 0 1 1 0 13H5v-13zm-4 3.2H2.5m3.5 3.3H2.5m3.5 3.3H2.5"/>',
  handbrake:
    '<path d="M12 3v7m0 0c-2.8 0-4.5 1.5-5.3 4.5L5 21m7-11c2.8 0 4.5 1.5 5.3 4.5L19 21M8 5.5h8"/>',
  horn: '<path d="M4 10v4h3l5 4V6l-5 4zm12-2.5a5 5 0 0 1 0 9m2.5-12a8.5 8.5 0 0 1 0 15"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.5-2.4 1A7 7 0 0 0 14.4 5L14 2.5h-4L9.6 5A7 7 0 0 0 7.5 6.8l-2.4-1-2 3.5 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 2.1 1.8l.4 2.5h4l.4-2.5a7 7 0 0 0 2.1-1.8l2.4 1 2-3.5-2-1.5A7 7 0 0 0 19 12Z"/>',
  audio: '<path d="M4 10v4h3l5 4V6l-5 4zm11.5-1.5a4 4 0 0 1 0 7"/>',
  language:
    '<path d="M4 5h9M8.5 3v2c0 4-2 7-4.5 9m2.5-5c1.2 2.4 3.4 4.4 6 5m5-9h4m-2-2v2c0 4-2 7-4.5 9"/>',
  accessibility:
    '<circle cx="12" cy="4.5" r="1.8"/><path d="M4.5 8.5h15M12 8.5v5l-3 7m3-7 3 7m-5-4h5"/>',
  pause: '<path d="M8 5v14m8-14v14"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  back: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  warning: '<path d="M12 3.5 22 20H2zm0 6v5m0 2.5v.1"/>',
  gamepad:
    '<path d="M7 8h10a5 5 0 0 1 5 5v1.5a2.5 2.5 0 0 1-4.4 1.7L15 13H9l-2.6 3.2A2.5 2.5 0 0 1 2 14.5V13a5 5 0 0 1 5-5Zm1 3v4m-2-2h4m9-1.2v.1m2-1.8v.1"/>',
  keyboard:
    '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M5.5 9.5h.1m3 0h.1m3 0h.1m3 0h.1m3 0h.1M6 14.5h12"/>',
};

export function uiIcon(name: UiIconName, className = "ui-icon") {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

export function uiIconSprite() {
  return `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${UI_ICON_NAMES.map(
    (name) => `<symbol id="ui-icon-${name}" viewBox="0 0 24 24">${PATHS[name]}</symbol>`,
  ).join("")}</svg>`;
}
