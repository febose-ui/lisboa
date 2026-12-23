import {
  AdditiveBlending,
  BufferAttribute,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  type Scene,
} from "three";
import type { EventBus, TerrainSampler, Vec3 } from "../contracts";
import { createGameplaySystem, createMissionBriefs } from "../gameplay";

const beaconHeight = 70;

/** A shaft of light over the objective, so it reads above rooftops and crowds. */
function createBeacon() {
  const geometry = new CylinderGeometry(1.5, 1.5, beaconHeight, 20, 1, true);
  geometry.translate(0, beaconHeight / 2, 0);
  const heights = geometry.getAttribute("position");
  const colours = new Float32Array(heights.count * 3);
  for (let i = 0; i < heights.count; i++) {
    const glow = heights.getY(i) < 1 ? 1 : 0;
    colours.set([glow, 0.7 * glow, 0.28 * glow], i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colours, 3));
  const beacon = new Mesh(
    geometry,
    new MeshBasicMaterial({
      vertexColors: true,
      blending: AdditiveBlending,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    }),
  );
  beacon.name = "Mission beacon";
  return beacon;
}

export interface LisbonMissionsOptions {
  /** True while the player is on transit and cannot step off to load. */
  readonly loadBlocked?: () => boolean;
}

export function createLisbonMissions(
  scene: Scene,
  events: EventBus,
  terrain: TerrainSampler,
  options: LisbonMissionsOptions = {},
) {
  const guidance = document.querySelector<HTMLElement>("#objective")!;
  const panel = document.querySelector<HTMLElement>("#mission-panel");
  const menu = document.querySelector<HTMLSelectElement>("#mission-list");
  const status = document.querySelector<HTMLOutputElement>("#mission-status");
  const start = document.querySelector<HTMLButtonElement>("#mission-start");
  const abandon = document.querySelector<HTMLButtonElement>("#mission-abandon");
  if (!panel || !menu || !status || !start || !abandon) return;

  const missions = createMissionBriefs().map(({ mission }) => mission);
  const system = createGameplaySystem({
    missions,
    events,
    // Long enough for a patrol car to arrive, and to notice having shaken one off.
    wanted: { cooloffSeconds: 14, decayPerSecond: 0.02 },
  });
  const stars = document.querySelector<HTMLOutputElement>("#wanted");
  const pointer = new Mesh(
    new ConeGeometry(1.3, 2.4, 12),
    new MeshBasicMaterial({ color: 0xffc759 }),
  );
  pointer.rotation.z = Math.PI;
  pointer.visible = false;
  const beacon = createBeacon();
  beacon.visible = false;
  scene.add(pointer, beacon);

  for (const mission of missions) menu.add(new Option(mission.title.en, mission.id));
  const brief = document.querySelector<HTMLElement>("#mission-brief");
  const describe = () => {
    const mission = missions.find(({ id }) => id === menu.value);
    if (brief && mission)
      brief.textContent = `${mission.description.en} Pays €${mission.rewardEur}.`;
  };
  menu.addEventListener("change", describe);
  describe();
  panel.hidden = false;
  const storageKey = "lisboa-gameplay-v1";
  let notice = "";
  let lastStatus = "";
  let insidePocket = false;
  let resultSeconds = 0;
  let canPhotograph = false;
  let pursuitSeconds = 0;
  const pursuitHoldSeconds = 45;
  /** Long enough to read the result and capture it after a slow software frame. */
  const resultHoldSeconds = 30;
  const escapeActive = () =>
    system.activeMission?.objectives.some(({ type }) => type === "escape") ?? false;
  const pursuitOver = () => escapeActive() && pursuitSeconds >= pursuitHoldSeconds;
  const startMission = (missionId: string) => {
    if (!system.startById(missionId)) return false;
    pursuitSeconds = 0;
    resultSeconds = 0;
    // An escape brief starts with the patrol already on the player.
    if (escapeActive()) system.reportCrime("standard");
    notice = "";
    // The objective card sits under this panel.
    if (panel instanceof HTMLDetailsElement) panel.open = false;
    return true;
  };
  start.addEventListener("click", () => {
    startMission(menu.value);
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
      if (options.loadBlocked?.()) {
        notice = "Get off before loading";
        return;
      }
      const save = localStorage.getItem(storageKey);
      const before = system.snapshot.missionId;
      if (save && system.load(save).ok) {
        notice = "Mission loaded";
        const id = system.snapshot.missionId;
        // Repeating a load of the same escape mission must not restart its pursuit hold.
        if (id !== before) pursuitSeconds = 0;
        if (id) menu.value = id;
        describe();
      } else notice = "No playable save";
    } catch {
      notice = "Save unavailable";
    }
  });
  return {
    /** Current mission, timer, money and wanted state, for QA. */
    get snapshot() {
      return system.snapshot;
    },
    /** Starts a brief by id; an escape brief raises the wanted level. */
    start(missionId: string) {
      return missions.some(({ id }) => id === missionId) && startMission(missionId);
    },
    /** Stars from 0 to 5, and whether the police have lost the player. */
    get wanted() {
      const { level, evading } = system.snapshot.wanted;
      return { level, evading };
    },
    /** Heat to add, where 0.2 is one star. */
    crime(heat: number) {
      // Escape briefs keep their opening wanted level; scrapes do not add stars.
      if (escapeActive()) return;
      system.reportCrime(heat);
    },
    spotted() {
      system.spotted();
    },
    /** Ends the chase and returns the fine that was paid. */
    arrest() {
      const { wanted, moneyEur } = system.snapshot;
      const fine = Math.min(moneyEur, 50 * wanted.level);
      system.addMoney(-fine);
      system.clearWanted();
      // Being caught ends an escape brief; other missions simply lose their heat.
      if (escapeActive()) system.fail();
      return fine;
    },
    /** True while a photo target is in range. */
    get canPhotograph() {
      return canPhotograph;
    },
    photo() {
      const objective = system.snapshot.objective;
      if (!insidePocket && objective?.type === "photograph") system.takePhoto(objective.targetId);
    },
    step(delta: number, position: Vec3, inside = false) {
      insidePocket = inside;
      system.step(delta);
      // The patrol keeps the heat on through the opening pursuit, then the
      // normal cool-off lets a clean escape shake them.
      if (escapeActive() && !pursuitOver()) system.spotted();
      if (system.activeMission) pursuitSeconds += delta;
      // An interior pocket shares the entrance's map position, so it cannot advance objectives.
      if (!inside) system.updatePosition(position);
      const { mission, missionId, objective, objectiveRemainingSeconds, moneyEur } =
        system.snapshot;
      const { level, evading } = system.snapshot.wanted;
      if (stars && stars.dataset.level !== String(level)) {
        stars.dataset.level = String(level);
        stars.hidden = level === 0;
        stars.textContent = "★".repeat(level) + "☆".repeat(5 - level);
        stars.setAttribute("aria-label", `Wanted level ${level} of 5`);
      }
      stars?.classList.toggle("evading", evading);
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
      // Leave the result on screen for a moment; the panel is usually shut.
      if (mission.status !== lastStatus) {
        const ended = mission.status === "completed" || mission.status === "failed";
        resultSeconds = ended && lastStatus === "active" ? resultHoldSeconds : 0;
        lastStatus = mission.status;
      }
      resultSeconds = Math.max(0, resultSeconds - delta);
      canPhotograph = false;
      pointer.visible = beacon.visible = false;
      if (objective) {
        const { x, z } = objective.position;
        const y = terrain.getHeightAt(x, z) ?? 0;
        const exact = Math.hypot(x - position.x, z - position.z);
        const metres = Math.round(exact);
        // The beam marks a distant objective even before its ground tile streams in.
        beacon.visible = true;
        // Up close the light would fill the view, so only the arrow stays, out of the way.
        beacon.material.opacity = 0.17 * Math.min(1, Math.max(0, (metres - 5) / 20));
        pointer.visible = beacon.visible && metres > 5;
        beacon.position.set(x, y, z);
        pointer.position.set(x, y + 3 + 0.35 * Math.sin(performance.now() / 420), z);
        text = `${objective.label.en} · ${metres} m`;
        if (objectiveRemainingSeconds !== null)
          text += ` · ${Math.ceil(objectiveRemainingSeconds)} s`;
        canPhotograph = !inside && objective.type === "photograph" && exact <= objective.radiusM;
        if (canPhotograph) text += " · C take photo";
      }
      guidance.hidden = !objective && resultSeconds === 0;
      if (guidance.textContent !== text) guidance.textContent = text;
      const next = [text, notice].filter(Boolean).join(" · ");
      if (status.textContent !== next) status.textContent = next;
      return objective?.position;
    },
  };
}
