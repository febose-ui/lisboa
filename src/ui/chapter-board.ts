import { gameplayCode, keyName } from "../player/controls";
import type { Camera } from "three";
import type { Mission } from "../contracts";
import type { GameplaySystem } from "../gameplay/runtime";
import { choiceKey, LOW_TIDE, resolveStory, STORY_CHOICES, storyLocks } from "../gameplay/low-tide";
import type { GameLanguage } from "./game-settings";
import { formatMoney } from "./strings";
import "./chapter-board.css";

const LOW_IDS = LOW_TIDE.map(({ mission }) => mission.id);

export function createChapterBoard(
  system: GameplaySystem,
  story: readonly Mission[],
  jobs: readonly Mission[],
  activities: readonly Mission[],
  menu: HTMLSelectElement,
  start: HTMLButtonElement,
  language: () => GameLanguage,
) {
  const game = document.getElementById("game")!;
  const developer = game.dataset.developer === "true";
  const tr = (en: string, pt: string) => (language() === "en" ? en : pt);
  const locks = storyLocks(story);
  const registry = new Map(system.missions.map((m) => [m.id, m]));
  const board = document.createElement("section");
  board.className = "chapter-board";
  board.innerHTML = `<header><strong></strong><span></span></header>
    <div class="chapter-series"></div><div class="chapter-list"></div>
    <div class="chapter-detail"><b></b><small></small></div>`;
  board.hidden = developer;
  const choices = document.createElement("div");
  choices.className = "chapter-choices";
  menu.before(board);
  menu.after(choices);
  const tabs = board.querySelector<HTMLElement>(".chapter-series")!;
  const list = board.querySelector<HTMLElement>(".chapter-list")!;
  const summary = board.querySelector<HTMLElement>(".chapter-detail")!;
  const overlay = document.createElement("aside");
  overlay.className = "chapter-banner";
  overlay.setAttribute("aria-live", "polite");
  overlay.innerHTML = "<small></small><strong></strong><span></span>";
  overlay.hidden = true;
  const prompt = document.createElement("div");
  prompt.className = "chapter-prompt";
  prompt.hidden = true;
  game.append(overlay, prompt);
  let picked = 0;
  let previous = "";
  let currentNearby: string | undefined;
  let time = 0;
  let replay = false;
  let active: Mission | undefined;
  const groups = [
    { en: "Low Tide", pt: "Maré baixa", missions: story.filter((m) => LOW_IDS.includes(m.id)) },
    { en: "The Ledger", pt: "O manifesto", missions: story.filter((m) => !LOW_IDS.includes(m.id)) },
    { en: "Jobs", pt: "Trabalhos", missions: jobs },
    { en: "Activities", pt: "Atividades", missions: activities },
  ];
  const entries = new Map<string, HTMLButtonElement>();
  const completed = (id: string) => system.snapshot.completedMissionIds.includes(id);
  function prerequisite(id: string) {
    const pre = locks.get(id);
    return pre && !completed(id) && !completed(pre.id) ? pre : undefined;
  }
  function select(id: string) {
    menu.value = id;
    menu.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function button(parent: HTMLElement, action: () => void) {
    const b = document.createElement("button");
    b.type = "button";
    b.addEventListener("click", action);
    parent.append(b);
    return b;
  }
  const tabButtons = groups.map((group) =>
    button(tabs, () =>
      select((group.missions.find((m) => !completed(m.id)) ?? group.missions[0]!).id),
    ),
  );
  for (const { missions } of groups) {
    for (const [index, m] of missions.entries()) {
      const b = button(list, () => select(m.id));
      b.dataset.brief = m.id;
      b.innerHTML = `<small>${String(index + 1).padStart(2, "0")}</small><span></span><i></i>`;
      entries.set(m.id, b);
    }
  }
  const routes = [0, 1].map((n) =>
    button(choices, () => {
      picked = n;
      refresh();
    }),
  );
  function route(m: Mission) {
    if (!STORY_CHOICES[m.id] || completed(m.id) || system.snapshot.mission.status === "active")
      return resolveStory(m, system.stats);
    return resolveStory(m, new Map(system.stats).set(choiceKey(m.id), picked));
  }
  function refresh() {
    const m = registry.get(menu.value);
    if (!m) return;
    const lang = language();
    const snapshot = system.snapshot;
    const running = snapshot.mission.status === "active";
    const done = snapshot.completedMissionIds;
    const groupIndex = groups.findIndex((g) => g.missions.includes(m));
    if (previous !== m.id) picked = system.stat(choiceKey(m.id)) === 1 ? 1 : 0;
    previous = m.id;
    board.querySelector("header strong")!.textContent = tr(
      "Lisbon noticeboard",
      "Quadro de Lisboa",
    );
    board.querySelector("header span")!.textContent = tr(
      `${done.length} / ${registry.size} complete`,
      `${done.length} / ${registry.size} concluídas`,
    );
    for (const [i, group] of groups.entries()) {
      tabButtons[i]!.textContent = tr(group.en, group.pt);
      tabButtons[i]!.setAttribute("aria-pressed", String(i === groupIndex));
      for (const entry of group.missions) {
        const row = entries.get(entry.id)!;
        row.hidden = i !== groupIndex;
        row.setAttribute("aria-pressed", String(entry.id === m.id));
        row.querySelector("span")!.textContent = entry.title[lang];
        row.querySelector("i")!.textContent =
          running && snapshot.missionId === entry.id
            ? tr("Active", "Em curso")
            : done.includes(entry.id)
              ? "✓"
              : prerequisite(entry.id)
                ? tr("Locked", "Bloqueada")
                : formatMoney(
                    (entry.id === m.id ? route(entry) : resolveStory(entry, system.stats))
                      .rewardEur,
                    lang,
                  );
      }
    }
    const blocked = prerequisite(m.id);
    const variants = STORY_CHOICES[m.id];
    choices.hidden = !variants || !!blocked;
    routes.forEach((b, index) => {
      b.hidden = choices.hidden;
      b.disabled = running || done.includes(m.id);
      b.textContent = variants?.[index]?.[lang] ?? "";
      b.setAttribute("aria-pressed", String(index === picked));
    });
    const selection = route(m);
    summary.querySelector("b")!.textContent = selection.title[lang];
    summary.querySelector("small")!.textContent = blocked
      ? tr("Complete ", "Conclua ") + blocked.title[lang]
      : done.includes(m.id)
        ? tr("Replay · reward already collected", "Repetir · recompensa já recebida")
        : `${selection.objectives.length} ${tr("stages", "etapas")}  ·  ${formatMoney(selection.rewardEur, lang)}`;
    start.disabled = running || !!blocked;
    if (!developer)
      start.textContent = done.includes(m.id) ? tr("Replay", "Repetir") : tr("Start", "Iniciar");
    for (const option of menu.options) option.disabled = !!prerequisite(option.value);
  }
  function banner(kind: string, tag: string, title: string, line: string) {
    overlay.dataset.kind = kind;
    overlay.querySelector("small")!.textContent = tag;
    overlay.querySelector("strong")!.textContent = title;
    overlay.querySelector("span")!.textContent = line;
    time = kind === "intro" ? 4.8 : 5.6;
    overlay.hidden = false;
  }
  function reset() {
    active = system.activeMission;
    replay = !!active && completed(active.id);
    previous = "";
    overlay.hidden = true;
    time = 0;
    refresh();
  }
  function launch(id: string) {
    if (prerequisite(id) || system.state.status === "active") return false;
    const key = choiceKey(id);
    const original = system.stat(key);
    const played = completed(id);
    if (STORY_CHOICES[id] && !played) system.setStat(key, picked);
    if (!system.startById(id)) {
      system.setStat(key, original);
      return false;
    }
    replay = played;
    active = system.activeMission!;
    const index = LOW_IDS.indexOf(id);
    if (index >= 0) {
      banner(
        "intro",
        tr("Low Tide", "Maré baixa") + `   /   0${index + 1}`,
        active.title[language()],
        active.description[language()],
      );
    } else overlay.hidden = true;
    refresh();
    return true;
  }
  // An entry point from the actual board and from nearby job markers.
  window.addEventListener("keydown", (event) => {
    if (
      gameplayCode(event.code) !== "KeyJ" ||
      event.repeat ||
      game.dataset.screen !== "play" ||
      !currentNearby ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    if (currentNearby !== "board") select(currentNearby);
    if (developer) {
      document.querySelector<HTMLDetailsElement>("#mission-panel")!.open = true;
    } else game.querySelector<HTMLButtonElement>('[data-action="missions"]')?.click();
  });
  return {
    refresh,
    launch,
    reset,
    available: (id: string) => !prerequisite(id),
    step(dt: number, nearby: string | undefined) {
      if (time > 0 && (time -= dt) <= 0) overlay.hidden = true;
      if (active && system.state.status !== "active") {
        if (system.state.status === "completed") {
          const next = story.find((m) => locks.get(m.id)?.id === active?.id && !completed(m.id));
          const note = next
            ? tr("Unlocked · ", "Desbloqueada · ") + next.title[language()]
            : tr("View jobs in Missions", "Veja os trabalhos em Missões");
          banner(
            "reward",
            replay
              ? tr("Replay complete", "Repetição concluída")
              : tr("Chapter complete", "Capítulo concluído"),
            active.title[language()],
            (replay ? "" : `+${formatMoney(active.rewardEur, language())}   ·   `) + note,
          );
        } else overlay.hidden = true;
        active = undefined;
        refresh();
      }
      currentNearby = nearby;
      prompt.hidden = !nearby || !overlay.hidden;
      if (nearby) {
        const label =
          (document.body.classList.contains("touch")
            ? ""
            : keyName("KeyJ", language() === "pt-PT") + "   ·   ") +
          (registry.get(nearby)?.title[language()] ?? tr("Noticeboard", "Quadro de anúncios"));
        if (prompt.textContent !== label) prompt.textContent = label;
      }
    },
    frameStory(camera: Camera) {
      if (
        overlay.hidden ||
        overlay.dataset.kind !== "intro" ||
        document.documentElement.dataset.reducedMotion === "true" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        return;
      // Pan from the collision-safe eye without moving through a wall.
      const t = 1 - time / 4.8;
      camera.rotateY(0.19 * Math.sin(Math.PI * t * 2) * Math.sin(Math.PI * t));
      camera.rotateX(0.065 * Math.sin(Math.PI * t));
    },
  };
}
