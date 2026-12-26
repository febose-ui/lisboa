import { keyName, padName, type Control } from "../player/controls";
import type { Vec2 } from "../contracts";
import type { GameLanguage } from "./game-settings";

/**
 * The first ten minutes (R7 C8). A new game starts "Dispatch at Dawn" at once
 * and teaches inside it: walk across the square to Inês at the arch, take the
 * car parked at the kerb in front of the arcade, drive to Chiado on the radar,
 * brake, then where the map and pause menu are. Each card waits for the
 * player to do the thing it teaches; Skip ends the lessons for good.
 */
export type Lesson = "walk" | "enter" | "drive" | "brake" | "menus";

const LEARNED = "lisboa:first-drive";
export const LESSONS = {
  walk: [
    "Inês is waiting by the arch with an envelope. Cross the square with {move} or the movement stick. Drag or use the camera stick to look.",
    "A Inês espera junto ao arco com um envelope. Atravesse a praça com {move} ou o analógico de movimento. Arraste ou use o analógico da câmara para olhar.",
  ],
  enter: [
    "Chiado is up the hill to the west. Walk to your turquoise hatchback at the kerb by the arcade and press {KeyE}.",
    "O Chiado fica na colina a oeste. Aproxime-se do carro azul-turquesa junto ao passeio em frente às arcadas e prima {KeyE}.",
  ],
  drive: [
    "Accelerate with {KeyW} and steer with {KeyA} and {KeyD}. Follow the yellow marker on the radar to the print shop.",
    "Acelere com {KeyW} e vire com {KeyA} e {KeyD}. Siga o marcador amarelo no radar até à tipografia.",
  ],
  brake: [
    "Brake with {Space} or pull the handbrake with {ShiftLeft}. Sound the horn with {KeyH} to warn pedestrians.",
    "Trave com {Space} ou puxe o travão de mão com {ShiftLeft}. Use a buzina com {KeyH} para avisar os peões.",
  ],
  menus: [
    "Open the map with {KeyM} and select Chiado print shop. Follow the route or press {KeyT} to travel. Press {Escape} for the menu.",
    "Abra o mapa com {KeyM} e escolha Tipografia do Chiado. Siga a rota ou prima {KeyT} para viajar. Prima {Escape} para ver o menu.",
  ],
} as const satisfies Record<Lesson, readonly [string, string]>;

const touchLessons = {
  walk: [
    "Use the left stick to reach Inês at the arch. Drag the street to look around.",
    "Use o manípulo esquerdo para chegar à Inês no arco. Arraste a rua para olhar em volta.",
  ],
  enter: [
    "Find the turquoise hatchback by the arcade and tap Car.",
    "Procure o carro azul-turquesa junto às arcadas e toque em Carro.",
  ],
  drive: [
    "Push the stick up to drive and sideways to steer. Follow the yellow marker.",
    "Empurre o manípulo para cima para acelerar e para os lados para virar. Siga a marca amarela.",
  ],
  brake: [
    "Hold Brake to stop. Tap Horn to warn pedestrians.",
    "Mantenha Travar premido para parar. Toque em Buzina para avisar os peões.",
  ],
  menus: [
    "Tap Map, select Chiado print shop and follow the route or tap Travel. Tap Pause for the menu.",
    "Toque em Mapa e escolha Tipografia do Chiado. Siga a rota ou toque em Viajar. Pausa abre o menu.",
  ],
} as const satisfies Record<Lesson, readonly [string, string]>;

export function lessonHint(lesson: Lesson, language: GameLanguage, inCar = false, touch = false) {
  const pt = language === "pt-PT";
  if (touch) {
    if (lesson === "walk" && inCar)
      return pt
        ? "Toque em Sair e recolha o envelope da Inês junto ao arco."
        : "Tap Exit and collect Inês’s envelope on foot by the arch.";
    return touchLessons[lesson][pt ? 1 : 0];
  }
  const message =
    lesson === "walk" && inCar
      ? pt
        ? "Prima {KeyE} para sair do carro e recolha o envelope da Inês junto ao arco."
        : "Press {KeyE} to get out and collect Inês’s envelope on foot by the arch."
      : LESSONS[lesson][pt ? 1 : 0];
  return message.replace(/\{(\w+)\}/g, (_, name: Control | "move") => {
    if (name === "move")
      return (["KeyW", "KeyA", "KeyS", "KeyD"] as const).map((key) => keyName(key, pt)).join(" ");
    const pad = padName(name);
    return keyName(name, pt) + (pad === "—" ? "" : (pt ? " ou " : " or ") + pad);
  });
}

/** How long the last card stays up once the player has read it. */
const MENUS_SECONDS = 14;

export interface OnboardingFrame {
  readonly position: Vec2;
  readonly starter?: Vec2;
  readonly viewHeading?: number;
  readonly driving: boolean;
  readonly speed: number;
  readonly braking: boolean;
  readonly missionActive: boolean;
  /** Id of the current objective of the active mission, if any. */
  readonly objectiveId?: string;
  readonly hide: boolean;
  readonly deltaSeconds?: number;
}

const DIRECTIONS = ["↑", "↖", "←", "↙", "↓", "↘", "→", "↗"] as const;

/** While the radar marks the parked car, point towards it on the card
 * relative to the current camera heading. */
export function starterDirection({ position, starter, viewHeading = 0 }: OnboardingFrame) {
  if (!starter) return "";
  const dx = position.x - starter.x;
  const dz = position.z - starter.z;
  const octant = Math.round((Math.atan2(dx, dz) - viewHeading) / (Math.PI / 4));
  return `${DIRECTIONS[((octant % 8) + 8) % 8]} ${Math.round(Math.hypot(dx, dz))} m`;
}

/** The next lesson after `lesson`, or the same one while it is not learned yet. */
export function nextLesson(
  lesson: Lesson,
  frame: OnboardingFrame,
  state: { braked: boolean; drivenSeconds: number },
): Lesson | "done" {
  if (!frame.missionActive) return "done";
  if (frame.objectiveId === "envelope") return "walk";
  switch (lesson) {
    case "walk":
      if (frame.driving) return "drive";
      return "enter";
    case "enter":
      return frame.driving ? "drive" : "enter";
    case "drive":
      return frame.driving && frame.speed >= 4 && state.drivenSeconds > 3 ? "brake" : "drive";
    case "brake":
      return state.braked && frame.speed <= 1.5 ? "menus" : "brake";
    case "menus":
      return "menus";
  }
}

export function createOnboarding(game: HTMLElement, startMission: () => boolean) {
  const panel = document.createElement("section");
  panel.className = "game-onboarding";
  panel.hidden = true;
  panel.innerHTML = `
    <header>
      <h2 id="onboarding-title"></h2>
      <button type="button" class="onboarding-dismiss"></button>
    </header>
    <p aria-live="polite"></p>
    <strong class="onboarding-car" hidden></strong>
    <ol class="onboarding-steps" aria-hidden="true"><li></li><li></li><li></li><li></li><li></li></ol>`;
  panel.setAttribute("aria-labelledby", "onboarding-title");
  game.append(panel);
  const heading = panel.querySelector("h2")!;
  const skip = panel.querySelector<HTMLButtonElement>(".onboarding-dismiss")!;
  const hint = panel.querySelector("p")!;
  const car = panel.querySelector<HTMLElement>(".onboarding-car")!;
  const steps = [...panel.querySelectorAll("li")];
  const order: readonly Lesson[] = ["walk", "enter", "drive", "brake", "menus"];
  let language: GameLanguage = "en";
  let lesson: Lesson | undefined;
  let braked = false;
  let drivenSeconds = 0;
  let menusSeconds = 0;
  let completed = false;
  let inCar = false;

  function localize() {
    const index = language === "pt-PT" ? 1 : 0;
    heading.textContent = index ? "Entrega ao Amanhecer" : "Dispatch at Dawn";
    skip.textContent = index ? "Saltar" : "Skip";
    hint.textContent = lesson
      ? lessonHint(lesson, language, inCar, document.body.classList.contains("touch"))
      : "";
  }
  function finish() {
    lesson = undefined;
    completed = true;
    panel.hidden = true;
    delete panel.dataset.lesson;
    try {
      localStorage.setItem(LEARNED, "1");
    } catch {
      /* Keep it dismissed for this session. */
    }
  }
  function show(next: Lesson) {
    lesson = next;
    panel.dataset.lesson = next;
    const at = order.indexOf(next);
    steps.forEach((step, index) => {
      step.dataset.state = index < at ? "done" : index === at ? "now" : "next";
    });
    localize();
  }
  skip.addEventListener("click", finish);

  return {
    get lesson() {
      return lesson;
    },
    setLanguage(value: GameLanguage) {
      language = value;
      localize();
    },
    /** A new game: start the first mission and, unless already learned, the lessons. */
    start() {
      if (!startMission()) return;
      try {
        completed ||= localStorage.getItem(LEARNED) === "1";
      } catch {
        /* Storage is optional. */
      }
      if (completed) return;
      braked = false;
      drivenSeconds = 0;
      menusSeconds = 0;
      show("walk");
    },
    dismiss: finish,
    setCovered(covered: boolean) {
      panel.hidden = covered || !lesson;
    },
    update(frame: OnboardingFrame) {
      if (!lesson) return;
      panel.hidden = frame.hide;
      if (frame.hide) return;
      const delta = frame.deltaSeconds ?? 1 / 60;
      if (inCar !== frame.driving) {
        inCar = frame.driving;
        localize();
      }
      if (frame.driving && frame.objectiveId !== "envelope" && frame.speed > 2)
        drivenSeconds += delta;
      if (lesson === "brake" && frame.braking) braked = true;
      // The mission is over (done, failed or abandoned): no lesson outlives it.
      const next = nextLesson(lesson, frame, { braked, drivenSeconds });
      if (next === "done") {
        finish();
        return;
      }
      if (lesson === "menus" && next === "menus") {
        menusSeconds += delta;
        if (menusSeconds > MENUS_SECONDS) finish();
        return;
      }
      if (next !== lesson) show(next);
      const direction = lesson === "enter" ? starterDirection(frame) : "";
      const label = direction
        ? `${direction} · ${language === "pt-PT" ? "Carro azul-turquesa" : "Turquoise hatchback"}`
        : "";
      if (car.textContent !== label) {
        car.hidden = !label;
        car.textContent = label;
      }
    },
  };
}
