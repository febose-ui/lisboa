import { makeCanvasTexture } from "../rendering/texture-factory";
import { actionPrompt } from "../ui/play-labels";
import { createChapterBoard } from "../ui/chapter-board";
import { createChapterMarkers } from "../ui/chapter-markers";
import { resolveStory } from "../gameplay/low-tide";
import { healthRegeneration } from "../gameplay/consequences";
import { BoxGeometry, ConeGeometry, Mesh, MeshBasicMaterial, type Scene } from "three";
import type { EventBus, TerrainSampler, Vec3 } from "../contracts";
import { createGameplaySystem, createMissionBriefs } from "../gameplay";
import { createMissionSession } from "../gameplay/mission-session";
import type { GameLanguage } from "../ui/game-settings";
import { PROGRESS_KEYS } from "../game/progress";
import { formatDistance } from "../ui/strings";
import type { SpeedUnits } from "../ui/types";
import {
  mergeCharactersIntoGameplaySave,
  readCharactersFromGameplaySave,
  type CharactersSave,
} from "../gameplay/save";
import type { WantedStepTuning } from "../gameplay/wanted";
import { LISBON_JOBS } from "../gameplay/lisbon-jobs";
import {
  AZULEJO_TILES,
  LISBON_STORY,
  meetsMissionRule,
  missingRequirement,
  missionRule,
  type MissionFrame,
  updateStoryObjective,
} from "../gameplay/lisbon-story";

interface MissionCast {
  save(): CharactersSave;
  load(value: CharactersSave): void;
  reset(): void;
  /** False while someone other than the story's lead is being played. */
  leads(): boolean;
  riding(): boolean;
  /** Steps out of any interior, so a retry never leaves the view behind a door. */
  comeOut(): void;
}

function tileMaterial() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const context = tile.getContext("2d");
  if (!context) return new MeshBasicMaterial({ color: 0x9bd6ff });
  context.fillStyle = "#ece0bd";
  context.fillRect(0, 0, 64, 64);
  context.strokeStyle = "#1f4e76";
  context.lineWidth = 3;
  context.strokeRect(4, 4, 56, 56);
  context.translate(32, 32);
  for (let turn = 0; turn < 4; turn++) {
    context.rotate(Math.PI / 2);
    context.fillStyle = "#2d6d9d";
    context.beginPath();
    context.ellipse(0, -13, 5, 12, 0, 0, 2 * Math.PI);
    context.fill();
  }
  const map = makeCanvasTexture({ name: `waypoint-tile`, role: "color" }, tile);
  return new MeshBasicMaterial({ map });
}

export function createLisbonMissions(
  scene: Scene,
  events: EventBus,
  terrain: TerrainSampler,
  restore: (frame: MissionFrame) => Promise<boolean>,
  flash: (text: string) => void = () => undefined,
) {
  const panel = document.querySelector<HTMLElement>("#mission-panel");
  const menu = document.querySelector<HTMLSelectElement>("#mission-list");
  const status = document.querySelector<HTMLOutputElement>("#mission-status");
  const description = document.querySelector<HTMLElement>("#mission-brief");
  const bank = document.querySelector<HTMLOutputElement>("#mission-bank");
  const current = document.querySelector<HTMLElement>("#mission-current");
  const start = document.querySelector<HTMLButtonElement>("#mission-start");
  const retry = document.querySelector<HTMLButtonElement>("#mission-retry");
  const abandon = document.querySelector<HTMLButtonElement>("#mission-abandon");
  if (
    !panel ||
    !menu ||
    !status ||
    !start ||
    !abandon ||
    !retry ||
    !current ||
    !description ||
    !bank
  )
    return;

  const story = LISBON_STORY.map(({ mission }) => mission);
  const jobs = LISBON_JOBS.map(({ mission }) => mission);
  const activities = createMissionBriefs().map(({ mission }) => mission);
  let language: GameLanguage = "en";
  let units: SpeedUnits = "metric";
  const tr = (en: string, pt: string) => (language === "pt-PT" ? pt : en);
  const system = createGameplaySystem({
    missions: [...story, ...jobs, ...activities],
    resolveMission: resolveStory,
    events,
    wanted: { cooloffSeconds: 9 },
  });
  const session = createMissionSession(system);
  const pointer = new Mesh(
    new ConeGeometry(1.3, 2.4, 12),
    new MeshBasicMaterial({ color: 0xffc759 }),
  );
  pointer.name = "mission-arrow";
  pointer.rotation.z = Math.PI;
  pointer.visible = false;
  scene.add(pointer);

  const geometry = new BoxGeometry(0.5, 0.5, 0.06);
  const material = tileMaterial();
  const tiles = AZULEJO_TILES.map((tile) => {
    const mesh = new Mesh(geometry, material);
    mesh.visible = false;
    scene.add(mesh);
    return { ...tile, mesh };
  });
  const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
  function nearbyTile(position: Vec3) {
    const collected = system.snapshot.collectibleIds;
    return tiles.find(
      (tile) =>
        !collected.includes(tile.id) &&
        distance(tile.position, position) < 2.1 &&
        Math.abs(tile.mesh.position.y - position.y) < 2,
    );
  }

  for (const [label, group] of [
    ["Story missions", story],
    ["Jobs around Lisbon", jobs],
    ["Side activities", activities],
  ] as const) {
    const options = document.createElement("optgroup");
    options.label = label;
    for (const mission of group) options.append(new Option(mission.title.en, mission.id));
    menu.append(options);
  }
  const board = createChapterBoard(system, story, jobs, activities, menu, start, () => language);
  const markers = createChapterMarkers(scene, terrain, system.missions, story);
  function refreshBoard() {
    board.refresh();
    markers.refresh(board.available);
  }
  const updateBrief = () => {
    refreshBoard();
    description.textContent =
      system.missions.find(({ id }) => id === menu.value)?.description[language] ?? "";
  };
  menu.addEventListener("change", updateBrief);
  updateBrief();
  panel.hidden = false;

  const { manual: storageKey, automatic: autosaveKey } = PROGRESS_KEYS;
  let notice = "";
  let restoring = false;
  let currentFrame: MissionFrame | undefined;
  let cast: MissionCast | undefined;

  function riding() {
    if (cast) return cast.riding();
    const mode = currentFrame?.mode;
    return mode === "tram" || mode === "ferry" || mode === "transit";
  }

  /** The save as written to storage, with the three characters added. */
  function serialize() {
    const text = system.serializeSave();
    return (cast && mergeCharactersIntoGameplaySave(text, cast.save())) ?? text;
  }

  function loadProgress(continueGame: boolean) {
    if (riding()) {
      notice = tr("Get off before loading", "Saia do transporte antes de carregar");
      flash(notice);
      return false;
    }
    try {
      const manual = localStorage.getItem(storageKey);
      const automatic = localStorage.getItem(autosaveKey);
      const save = continueGame ? (automatic ?? manual) : (manual ?? automatic);
      if (save && system.load(save).ok) {
        session.loaded();
        notice = tr("Mission loaded", "Missão carregada");
        const id = system.snapshot.missionId;
        if (id) menu!.value = id;
        board.reset();
        updateBrief();
        const people = readCharactersFromGameplaySave(save);
        if (people) cast?.load(people);
        return true;
      }
      notice = tr("No playable save", "Nenhum jogo guardado");
    } catch {
      notice = tr("Save unavailable", "Jogo guardado indisponível");
    }
    return false;
  }

  function autosave() {
    try {
      localStorage.setItem(autosaveKey, serialize());
    } catch {
      // Private browsing may disable persistence. The session remains playable.
    }
  }

  function startBrief(id: string) {
    if (cast && !cast.leads() && story.some((mission) => mission.id === id)) {
      notice = tr(
        "The story is Rui’s · switch to him first",
        "A história é do Rui · troque primeiro para ele",
      );
      flash(notice);
      return false;
    }
    if (!board.launch(id)) return false;
    notice = "";
    session.begin();
    return true;
  }
  start.addEventListener("click", () => startBrief(menu.value));
  abandon.addEventListener("click", () => {
    if (system.fail()) {
      notice = tr("Mission abandoned", "Missão abandonada");
      board.reset();
      refreshBoard();
      panel.dataset.missionState = "failed";
      abandon.hidden = true;
      retry.hidden = !session.checkpoint;
      autosave();
    }
  });
  retry.addEventListener("click", () => {
    const target = session.checkpoint;
    if (!target || restoring) return;
    restoring = true;
    retry.disabled = true;
    cast?.comeOut();
    void restore(target)
      .then((moved) => {
        if (moved && session.resume()) {
          board.reset();
          notice = tr("Checkpoint restored", "Ponto de controlo restaurado");
          flash(notice);
        } else if (riding())
          notice = tr("Leave transit before retrying", "Saia do transporte antes de repetir");
        else notice = tr("Try again in a moment", "Tente de novo dentro de momentos");
      })
      .catch(() => {
        notice = tr("Checkpoint unavailable", "Ponto de controlo indisponível");
      })
      .finally(() => {
        restoring = false;
        retry.disabled = false;
      });
  });
  document.querySelector("#mission-save")?.addEventListener("click", () => {
    try {
      localStorage.setItem(storageKey, serialize());
      notice = tr("Mission saved", "Missão guardada");
    } catch {
      notice = tr("Save unavailable", "Jogo guardado indisponível");
    }
  });
  document.querySelector("#mission-load")?.addEventListener("click", () => loadProgress(false));
  let sinceDamage = Infinity;
  function injure(amount: number) {
    if (!(amount > 0)) return;
    sinceDamage = 0;
    system.damage(amount);
  }
  events.on("player:vehicle-hit", ({ speedMps }) => injure(Math.min(60, speedMps * 2.7)));

  return {
    frameStory: board.frameStory,
    startDelivery() {
      const first = system.missions[0]?.id;
      if (!first || !startBrief(first)) return false;
      menu.value = first;
      updateBrief();
      return true;
    },
    startById(id: string) {
      if (!startBrief(id)) return false;
      menu.value = id;
      updateBrief();
      return true;
    },
    hasSave() {
      try {
        return Boolean(localStorage.getItem(storageKey) ?? localStorage.getItem(autosaveKey));
      } catch {
        return false;
      }
    },
    continueGame() {
      return loadProgress(true);
    },
    /** Who is being played: saved with the game, and Rui alone carries the story. */
    setCast(value: MissionCast) {
      cast = value;
    },
    newGame() {
      system.reset();
      cast?.reset();
      board.reset();
      refreshBoard();
      session.begin();
      notice = "";
    },
    setLanguage(value: GameLanguage, distanceUnits: SpeedUnits) {
      language = value;
      units = distanceUnits;
      const [storyGroup, jobsGroup, sideGroup] = menu.querySelectorAll("optgroup");
      if (storyGroup) storyGroup.label = tr("Story missions", "Missões da história");
      if (jobsGroup) jobsGroup.label = tr("Jobs around Lisbon", "Trabalhos pela cidade");
      if (sideGroup) sideGroup.label = tr("Side activities", "Atividades secundárias");
      for (const option of menu.options)
        option.textContent =
          system.missions.find(({ id }) => id === option.value)?.title[value] ?? "";
      const labels = [
        ["summary", "Missions", "Missões"],
        ["#mission-start", "Start", "Iniciar"],
        ["#mission-abandon", "Abandon", "Abandonar"],
        ["#mission-retry", "Retry checkpoint", "Repetir ponto de controlo"],
        ["#mission-save", "Save", "Guardar"],
        ["#mission-load", "Load", "Carregar"],
      ] as const;
      for (const [selector, en, pt] of labels) {
        const element = panel.querySelector(selector);
        if (element) element.textContent = tr(en, pt);
      }
      menu.setAttribute("aria-label", tr("Mission", "Missão"));
      updateBrief();
    },
    get wanted() {
      return system.wanted;
    },
    get snapshot() {
      return system.snapshot;
    },
    reportCrime: system.reportCrime,
    clearWanted: () => system.clearWanted(),
    /** Numeric progress kept in the save, such as district notoriety. */
    stat: (key: string) => system.stat(key),
    setStat: (key: string, value: number | undefined) => system.setStat(key, value),
    get stats() {
      return system.stats;
    },
    /** Writes the autosave now, for example after a paid repaint. */
    autosave,
    get health() {
      return system.snapshot.health;
    },
    injure,
    /** Restores full health after a hospital stay. */
    revive() {
      sinceDamage = Infinity;
      system.heal(100);
    },
    /** Heals by `amount` (a café bica, R7 C12). */
    heal(amount: number) {
      if (amount > 0) system.heal(amount);
    },
    /** Writes the manual save, as the Save button does; false if storage is unavailable. */
    saveGame() {
      try {
        localStorage.setItem(storageKey, serialize());
        autosave();
        return true;
      } catch {
        return false;
      }
    },
    /**
     * Starts the first job around Lisbon not yet completed, from the café's
     * jobs board. Returns its title, or undefined while a mission is running or
     * once every job is done.
     */
    startNextJob() {
      if (system.snapshot.mission.status === "active") return undefined;
      const done = system.snapshot.completedMissionIds;
      const next = jobs.find(({ id }) => !done.includes(id));
      if (!next || !startBrief(next.id)) return undefined;
      menu.value = next.id;
      updateBrief();
      return next.title[language];
    },
    /** Takes a fine or bill from the wallet and saves the result. */
    charge(amountEur: number) {
      if (amountEur > 0) system.addMoney(-amountEur);
      autosave();
    },
    /** Adds earnings to the wallet and saves the result. */
    pay(amountEur: number) {
      if (amountEur > 0) system.addMoney(amountEur);
      autosave();
    },
    failActive: () => system.fail(),
    nearbyTile,
    collectTile(position: Vec3) {
      const tile = nearbyTile(position);
      if (!tile || !system.collect(tile.id, 20)) return undefined;
      autosave();
      return tile.name;
    },
    photo() {
      const { objective, missionId, wanted } = system.snapshot;
      if (
        !objective?.targetId ||
        !currentFrame ||
        !meetsMissionRule(
          missionRule(missionId, objective.id),
          objective,
          currentFrame,
          wanted.level,
        )
      )
        return;
      system.updatePosition(currentFrame.position);
      system.takePhoto(objective.targetId);
    },
    step(
      delta: number,
      frame: MissionFrame,
      observedByPolice = false,
      heat?: WantedStepTuning,
      pickup?: Vec3,
    ) {
      if (restoring) return;
      currentFrame = frame;
      sinceDamage += delta;
      const regained = healthRegeneration(delta, {
        health: system.snapshot.health,
        sinceDamageS: sinceDamage,
      });
      if (regained > 0) system.heal(regained);
      const timedOut = system.step(delta, observedByPolice, heat).kind === "mission-failed";
      if (session.enter(frame)) autosave();
      updateStoryObjective(system, frame);
      if (session.enter(frame)) autosave();
      const {
        mission,
        missionId,
        objective,
        objectiveIndex,
        objectiveRemainingSeconds,
        moneyEur,
        collectibleIds,
      } = system.snapshot;
      if (panel.dataset.missionState !== mission.status) {
        refreshBoard();
        if (panel.dataset.missionState === "active" && mission.status === "failed")
          flash(
            (timedOut
              ? tr("Out of time", "Tempo esgotado")
              : tr("Mission failed", "Missão falhada")) +
              (session.checkpoint
                ? tr(" · Retry from Missions in the menu", " · Repita em Missões no menu")
                : ""),
          );
      }
      board.step(delta, markers.step(delta, frame, objective?.id));
      abandon.hidden = mission.status !== "active";
      retry.hidden = !session.checkpoint;
      panel.dataset.missionState = mission.status;
      panel.dataset.missionId = missionId ?? "";
      panel.dataset.objectiveIndex = String(objectiveIndex);
      const funds = `€${Math.round(moneyEur)} · ${tr("Tiles", "Azulejos")} ${collectibleIds.length}/${tiles.length}`;
      if (bank.textContent !== funds) bank.textContent = funds;
      for (const tile of tiles) {
        const height = terrain.getHeightAt(tile.position.x, tile.position.z);
        tile.mesh.visible =
          height !== undefined &&
          !collectibleIds.includes(tile.id) &&
          distance(tile.position, frame.position) < 80;
        if (tile.mesh.visible) {
          tile.mesh.position.set(tile.position.x, (height ?? 0) + 1.05, tile.position.z);
          tile.mesh.rotation.y += delta * 1.4;
        }
      }

      pointer.visible = false;
      let text =
        mission.status === "completed"
          ? tr("Mission complete", "Missão concluída")
          : mission.status === "failed"
            ? tr("Mission failed", "Missão falhada")
            : "";
      if (objective) {
        // Only redirect guidance. The real objective and its countdown stay active.
        const target = pickup ?? objective.position;
        const { x, y, z } = target;
        const rule = missionRule(missionId, objective.id);
        const ground = terrain.getHeightAt(x, z);
        pointer.visible = ground !== undefined;
        pointer.position.set(x, (rule.heightToleranceM === undefined ? (ground ?? y) : y) + 3, z);
        const metres = Math.round(distance(target, frame.position));
        const label = pickup
          ? tr("Reach the turquoise hatchback", "Vá até ao carro azul-turquesa")
          : objective.label[language];
        text = `${label} · ${formatDistance(metres, language, units)}`;
        const missing = pickup
          ? undefined
          : missingRequirement(rule, objective, frame, system.wanted.level);
        if (missing) text += ` · ${missing[language]}`;
        if (objectiveRemainingSeconds !== null)
          text += ` · ${Math.ceil(objectiveRemainingSeconds)} s`;
        if (objective.type === "photograph" && metres <= objective.radiusM)
          text += " · " + actionPrompt("capture", tr);
      }
      current.hidden = !objective;
      if (current.textContent !== text) current.textContent = text;
      const next = [text, notice].filter(Boolean).join(" · ");
      if (status.textContent !== next) status.textContent = next;
    },
  };
}
