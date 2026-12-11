import { ConeGeometry, Mesh, MeshBasicMaterial, type Scene } from "three";
import type { EventBus, TerrainSampler, Vec3 } from "../contracts";
import { createGameplaySystem, createMissionBriefs } from "../gameplay";

export function createLisbonMissions(scene: Scene, events: EventBus, terrain: TerrainSampler) {
  const panel = document.querySelector<HTMLElement>("#mission-panel");
  const menu = document.querySelector<HTMLSelectElement>("#mission-list");
  const status = document.querySelector<HTMLOutputElement>("#mission-status");
  const start = document.querySelector<HTMLButtonElement>("#mission-start");
  const abandon = document.querySelector<HTMLButtonElement>("#mission-abandon");
  if (!panel || !menu || !status || !start || !abandon) return;

  const missions = createMissionBriefs().map(({ mission }) => mission);
  const system = createGameplaySystem({ missions, events, wanted: { cooloffSeconds: 9 } });
  const pointer = new Mesh(
    new ConeGeometry(1.3, 2.4, 12),
    new MeshBasicMaterial({ color: 0xffc759 }),
  );
  pointer.rotation.z = Math.PI;
  pointer.visible = false;
  scene.add(pointer);

  for (const mission of missions) menu.add(new Option(mission.title.en, mission.id));
  panel.hidden = false;
  const storageKey = "lisboa-gameplay-v1";
  let notice = "";
  start.addEventListener("click", () => {
    if (system.startById(menu.value)) notice = "";
  });
  abandon.addEventListener("click", () => {
    if (system.fail()) notice = "Mission abandoned";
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
      const save = localStorage.getItem(storageKey);
      if (save && system.load(save).ok) {
        notice = "Mission loaded";
        const id = system.snapshot.missionId;
        if (id) menu.value = id;
      } else notice = "No playable save";
    } catch {
      notice = "Save unavailable";
    }
  });
  return {
    get wanted() {
      return system.snapshot.wanted;
    },
    reportCrime: system.reportCrime,
    photo() {
      const target = system.snapshot.objective?.targetId;
      if (target) system.takePhoto(target);
    },
    step(delta: number, position: Vec3, observedByPolice = false) {
      system.step(delta, observedByPolice);
      system.updatePosition(position);
      const { mission, missionId, objective, objectiveRemainingSeconds, moneyEur } =
        system.snapshot;
      start.disabled = mission.status === "active";
      abandon.hidden = mission.status !== "active";
      panel.dataset.missionState = mission.status;
      panel.dataset.missionId = missionId ?? "";
      let text =
        mission.status === "completed"
          ? `Mission complete · €${moneyEur}`
          : mission.status === "failed"
            ? "Mission failed"
            : "";
      pointer.visible = false;
      if (objective) {
        const { x, z } = objective.position;
        const y = terrain.getHeightAt(x, z);
        pointer.visible = y !== undefined;
        pointer.position.set(x, (y ?? 0) + 3, z);
        const metres = Math.round(Math.hypot(x - position.x, z - position.z));
        text = `${objective.label.en} · ${metres} m`;
        if (objectiveRemainingSeconds !== null)
          text += ` · ${Math.ceil(objectiveRemainingSeconds)} s`;
        if (objective.type === "photograph" && metres <= objective.radiusM)
          text += " · C take photo";
      }
      const next = [text, notice].filter(Boolean).join(" · ");
      if (status.textContent !== next) status.textContent = next;
    },
  };
}
