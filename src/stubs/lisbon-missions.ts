import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  type Scene,
} from "three";
import type { EventBus, TerrainSampler, Vec3 } from "../contracts";
import { createGameplaySystem, createMissionBriefs } from "../gameplay";
import {
  AZULEJO_TILES,
  LISBON_STORY,
  meetsMissionRule,
  missionRule,
  type MissionFrame,
  updateStoryObjective,
} from "../gameplay/lisbon-story";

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
  const map = new CanvasTexture(tile);
  map.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map });
}

export function createLisbonMissions(
  scene: Scene,
  events: EventBus,
  terrain: TerrainSampler,
  restore: (frame: MissionFrame) => Promise<boolean>,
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
  const activities = createMissionBriefs().map(({ mission }) => mission);
  const system = createGameplaySystem({
    missions: [...story, ...activities],
    events,
    wanted: { cooloffSeconds: 9 },
  });
  const pointer = new Mesh(
    new ConeGeometry(1.3, 2.4, 12),
    new MeshBasicMaterial({ color: 0xffc759 }),
  );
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
    ["Side activities", activities],
  ] as const) {
    const options = document.createElement("optgroup");
    options.label = label;
    for (const mission of group) options.append(new Option(mission.title.en, mission.id));
    menu.append(options);
  }
  const updateBrief = () => {
    description.textContent =
      system.missions.find(({ id }) => id === menu.value)?.description.en ?? "";
  };
  menu.addEventListener("change", updateBrief);
  updateBrief();
  panel.hidden = false;

  const storageKey = "lisboa-gameplay-v1";
  const autosaveKey = "lisboa-autosave-v1";
  let notice = "";
  let stageKey = "";
  let checkpoint: { missionId: string; frame: MissionFrame; save: string } | undefined;
  let restoring = false;
  let currentFrame: MissionFrame | undefined;

  function autosave() {
    try {
      localStorage.setItem(autosaveKey, system.serializeSave());
    } catch {
      // Private browsing may disable persistence. The session remains playable.
    }
  }

  function enterStage(frame: MissionFrame, captureCheckpoint = true) {
    const { missionId, objective, wanted } = system.snapshot;
    const key = missionId && objective ? `${missionId}/${objective.id}` : "";
    if (key === stageKey) return;
    stageKey = key;
    if (missionId && objective) {
      const rule = missionRule(missionId, objective.id);
      if (rule.alert && wanted.heat < rule.alert) system.reportCrime(rule.alert - wanted.heat);
      if (
        captureCheckpoint &&
        (frame.mode === "walk" || frame.mode === "drive" || frame.mode === "taxi")
      )
        checkpoint = { missionId, frame, save: system.serializeSave() };
    }
    autosave();
  }

  start.addEventListener("click", () => {
    if (system.startById(menu.value)) {
      notice = "";
      stageKey = "";
      checkpoint = undefined;
    }
  });
  abandon.addEventListener("click", () => {
    if (system.fail()) notice = "Mission abandoned";
  });
  retry.addEventListener("click", () => {
    if (!checkpoint || restoring || system.state.status !== "failed") return;
    const target = checkpoint;
    restoring = true;
    retry.disabled = true;
    void restore(target.frame)
      .then((moved) => {
        if (moved && system.load(target.save).ok) {
          stageKey = "";
          notice = "Checkpoint restored";
        } else notice = "Leave transit before retrying";
      })
      .catch(() => {
        notice = "Checkpoint unavailable";
      })
      .finally(() => {
        restoring = false;
        retry.disabled = false;
      });
  });
  document.querySelector("#mission-save")?.addEventListener("click", () => {
    try {
      localStorage.setItem(storageKey, system.serializeSave());
      notice = "Mission saved";
    } catch {
      notice = "Save unavailable";
    }
  });
  document.querySelector("#mission-load")?.addEventListener("click", () => {
    try {
      const save = localStorage.getItem(storageKey) ?? localStorage.getItem(autosaveKey);
      if (save && system.load(save).ok) {
        stageKey = "";
        checkpoint = undefined;
        notice = "Mission loaded";
        const id = system.snapshot.missionId;
        if (id) menu.value = id;
        updateBrief();
      } else notice = "No playable save";
    } catch {
      notice = "Save unavailable";
    }
  });
  events.on("player:vehicle-hit", ({ speedMps }) => {
    system.damage(Math.min(60, speedMps * 2.7));
  });

  return {
    get wanted() {
      return system.snapshot.wanted;
    },
    get snapshot() {
      return system.snapshot;
    },
    reportCrime: system.reportCrime,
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
    step(delta: number, frame: MissionFrame, observedByPolice = false) {
      if (restoring) return;
      currentFrame = frame;
      system.step(delta, observedByPolice);
      enterStage(frame);
      updateStoryObjective(system, frame);
      enterStage(frame);
      const {
        mission,
        missionId,
        objective,
        objectiveIndex,
        objectiveRemainingSeconds,
        moneyEur,
        collectibleIds,
      } = system.snapshot;
      start.disabled = mission.status === "active";
      abandon.hidden = mission.status !== "active";
      retry.hidden = mission.status !== "failed" || checkpoint?.missionId !== missionId;
      panel.dataset.missionState = mission.status;
      panel.dataset.missionId = missionId ?? "";
      panel.dataset.objectiveIndex = String(objectiveIndex);
      const funds = `€${Math.round(moneyEur)} · Tiles ${collectibleIds.length}/${tiles.length}`;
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
          ? "Mission complete"
          : mission.status === "failed"
            ? "Mission failed"
            : "";
      if (objective) {
        const { x, y, z } = objective.position;
        const rule = missionRule(missionId, objective.id);
        const ground = terrain.getHeightAt(x, z);
        pointer.visible = ground !== undefined;
        pointer.position.set(x, (rule.heightToleranceM === undefined ? (ground ?? y) : y) + 3, z);
        const metres = Math.round(distance(objective.position, frame.position));
        text = `${objective.label.en} · ${metres} m`;
        if (objectiveRemainingSeconds !== null)
          text += ` · ${Math.ceil(objectiveRemainingSeconds)} s`;
        if (objective.type === "photograph" && metres <= objective.radiusM)
          text += " · C take photo";
      }
      current.hidden = !objective;
      if (current.textContent !== text) current.textContent = text;
      const next = [text, notice].filter(Boolean).join(" · ");
      if (status.textContent !== next) status.textContent = next;
    },
  };
}
