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
const LESSONS = {
  walk: [
    "Inês is waiting by the arch with an envelope. Walk across the square with WASD or the left stick; drag or use the right stick to look.",
    "A Inês espera junto ao arco com um envelope. Atravesse a praça com WASD ou o analógico esquerdo; arraste ou use o analógico direito para olhar.",
  ],
  enter: [
    "Chiado is up the hill to the west. Your turquoise hatchback is parked at the kerb in front of the arcade: walk up to it and press E (X on a controller).",
    "O Chiado fica na colina a oeste. O seu carro azul-turquesa está estacionado junto ao passeio em frente às arcadas: aproxime-se e prima E (X no comando).",
  ],
  drive: [
    "W or the right trigger accelerates, A and D steer. The yellow dot on the radar is the print shop; a wedge on its rim points the way when it is far.",
    "W ou o gatilho direito acelera, A e D viram. O ponto amarelo no radar é a tipografia; quando está longe, uma seta na borda indica o caminho.",
  ],
  brake: [
    "Space brakes (A on a controller) and Shift pulls the handbrake. If people are in the road, H sounds the horn and they step aside.",
    "Espaço trava (A no comando) e Shift puxa o travão de mão. Se houver pessoas na rua, H toca a buzina e elas afastam-se.",
  ],
  menus: [
    "M opens the city map: click a street to set a route, T to travel there. Esc pauses; missions, sound and radio are in the pause menu.",
    "M abre o mapa da cidade: clique numa rua para traçar uma rota e T para viajar. Esc faz pausa; missões, som e rádio estão no menu de pausa.",
  ],
} as const satisfies Record<Lesson, readonly [string, string]>;

/** How long the last card stays up once the player has read it. */
const MENUS_SECONDS = 14;

export interface OnboardingFrame {
  readonly position: Vec2;
  readonly driving: boolean;
  readonly speed: number;
  readonly braking: boolean;
  readonly missionActive: boolean;
  /** Id of the current objective of the active mission, if any. */
  readonly objectiveId?: string;
  readonly hide: boolean;
  readonly deltaSeconds?: number;
}

/** The next lesson after `lesson`, or the same one while it is not learned yet. */
export function nextLesson(
  lesson: Lesson,
  frame: OnboardingFrame,
  state: { braked: boolean; drivenSeconds: number },
): Lesson | "done" {
  switch (lesson) {
    case "walk":
      if (frame.driving) return "drive";
      return frame.missionActive && frame.objectiveId !== "envelope" ? "enter" : "walk";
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
    <ol class="onboarding-steps" aria-hidden="true"><li></li><li></li><li></li><li></li><li></li></ol>`;
  panel.setAttribute("aria-labelledby", "onboarding-title");
  game.append(panel);
  const heading = panel.querySelector("h2")!;
  const skip = panel.querySelector<HTMLButtonElement>(".onboarding-dismiss")!;
  const hint = panel.querySelector("p")!;
  const steps = [...panel.querySelectorAll("li")];
  const order: readonly Lesson[] = ["walk", "enter", "drive", "brake", "menus"];
  let language: GameLanguage = "en";
  let lesson: Lesson | undefined;
  let braked = false;
  let drivenSeconds = 0;
  let menusSeconds = 0;
  let completed = false;

  function localize() {
    const index = language === "pt-PT" ? 1 : 0;
    heading.textContent = index ? "Entrega ao Amanhecer" : "Dispatch at Dawn";
    skip.textContent = index ? "Saltar" : "Skip";
    hint.textContent = lesson ? LESSONS[lesson][index] : "";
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
      startMission();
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
      if (frame.driving && frame.speed > 2) drivenSeconds += delta;
      if (lesson === "brake" && frame.braking) braked = true;
      // The mission is over (done, failed or abandoned): no lesson outlives it.
      if (!frame.missionActive && lesson !== "walk") {
        finish();
        return;
      }
      if (lesson === "menus") {
        menusSeconds += delta;
        if (menusSeconds > MENUS_SECONDS) finish();
        return;
      }
      const next = nextLesson(lesson, frame, { braked, drivenSeconds });
      if (next === "done") finish();
      else if (next !== lesson) show(next);
    },
  };
}
