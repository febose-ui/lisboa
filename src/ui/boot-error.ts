import type { GameLanguage } from "./game-settings";

export const BOOT_ERROR = {
  message: ["The game could not load.", "Não foi possível carregar o jogo."],
  help: [
    "Check your connection and try again. The practice area works without the city map.",
    "Verifique a ligação e tente novamente. A zona de treino funciona sem o mapa da cidade.",
  ],
  fixtureHelp: ["Check your connection and try again.", "Verifique a ligação e tente novamente."],
  retry: ["Try again", "Tentar novamente"],
  practice: ["Open the practice area", "Abrir a zona de treino"],
} as const satisfies Record<string, readonly [en: string, pt: string]>;

/** Replaces the loading progress with what went wrong and a way forward. */
export function showBootError(
  language: GameLanguage,
  shell = document.querySelector<HTMLElement>("#loading-shell"),
  search = location.search,
  reload = () => location.reload(),
) {
  if (!shell) return;
  const text = (key: keyof typeof BOOT_ERROR) => BOOT_ERROR[key][language === "pt-PT" ? 1 : 0];
  const practising = new URLSearchParams(search).get("world") === "fixture";
  shell.hidden = false;
  shell.dataset.failed = "true";
  shell.setAttribute("role", "alert");
  shell.querySelector("#loading")!.textContent = text("message");
  shell.querySelector("#loading-tip")!.textContent = text(practising ? "fixtureHelp" : "help");
  const actions = document.createElement("div");
  actions.className = "loading-actions";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = text("retry");
  retry.addEventListener("click", reload);
  actions.append(retry);
  if (!practising) {
    const practice = document.createElement("a");
    practice.href = "?world=fixture";
    practice.textContent = text("practice");
    actions.append(practice);
  }
  shell.querySelector(".loading-actions")?.remove();
  shell.append(actions);
  retry.focus();
}
