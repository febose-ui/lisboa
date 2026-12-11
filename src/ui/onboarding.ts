import type { Vec2 } from "../contracts";
import type { GameLanguage } from "./game-settings";

type Lesson = "walk" | "enter" | "drive" | "brake" | "mission";

const LEARNED = "lisboa:first-drive";
const LESSONS = {
  walk: [
    "Walk across the square with WASD or the left stick. Drag or use the right stick to look around.",
    "Atravesse a praça com WASD ou o analógico esquerdo. Arraste ou use o analógico direito para olhar.",
  ],
  enter: [
    "Approach the turquoise hatchback and press E or X on the controller to get in.",
    "Aproxime-se do carro azul-turquesa e prima E ou X no comando para entrar.",
  ],
  drive: [
    "Accelerate with W or the right trigger. Steer with A and D or the left stick.",
    "Acelere com W ou o gatilho direito. Vire com A e D ou o analógico esquerdo.",
  ],
  brake: [
    "Slow to a stop with Space or A on the controller.",
    "Pare com a barra de espaço ou A no comando.",
  ],
  mission: [
    "Your first delivery starts in Praça do Comércio. Follow the marker on foot.",
    "A primeira entrega começa na Praça do Comércio. Siga o marcador a pé.",
  ],
} as const satisfies Record<Lesson, readonly [string, string]>;

interface OnboardingFrame {
  readonly position: Vec2;
  readonly driving: boolean;
  readonly speed: number;
  readonly braking: boolean;
  readonly missionActive: boolean;
  readonly hide: boolean;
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
    <button type="button" class="onboarding-mission" hidden></button>`;
  panel.setAttribute("aria-labelledby", "onboarding-title");
  game.append(panel);
  const heading = panel.querySelector("h2")!;
  const skip = panel.querySelector<HTMLButtonElement>(".onboarding-dismiss")!;
  const hint = panel.querySelector("p")!;
  const mission = panel.querySelector<HTMLButtonElement>(".onboarding-mission")!;
  let language: GameLanguage = "en";
  let lesson: Lesson | undefined;
  let origin: Vec2;
  let braking = false;
  let completed = false;

  function localize() {
    const index = language === "pt-PT" ? 1 : 0;
    heading.textContent = index ? "Primeiro passeio" : "First drive";
    skip.textContent = index ? "Saltar" : "Skip";
    mission.textContent = index ? "Começar a entrega" : "Start the delivery";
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
    mission.hidden = next !== "mission";
    localize();
  }
  skip.addEventListener("click", finish);
  mission.addEventListener("click", () => {
    if (startMission()) finish();
  });

  return {
    setLanguage(value: GameLanguage) {
      language = value;
      localize();
    },
    start(position: Vec2) {
      try {
        completed ||= localStorage.getItem(LEARNED) === "1";
      } catch {
        /* Storage is optional. */
      }
      if (completed) return;
      origin = position;
      braking = false;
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
      if (frame.missionActive) {
        finish();
      } else if (
        lesson === "walk" &&
        Math.hypot(frame.position.x - origin.x, frame.position.z - origin.z) >= 2.4
      ) {
        show("enter");
      } else if (lesson === "enter" && frame.driving) {
        show("drive");
      } else if (lesson === "drive" && frame.speed >= 3.2) {
        show("brake");
      } else if (lesson === "brake") {
        braking ||= frame.braking;
        if (braking && frame.speed <= 0.8) show("mission");
      }
    },
  };
}
