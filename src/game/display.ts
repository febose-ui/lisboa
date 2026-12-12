import type { GameRuntime } from "./runtime";
import { automaticQuality, createQualityPicker, createRenderScale } from "./render-scale";
import type { GameShell } from "../ui/game-shell";
import type { createOnboarding } from "../ui/onboarding";
import type { GraphicsQuality } from "../stubs/lisbon-post";

import type { GameSettings, GameLanguage, GameQuality } from "../ui/game-settings";

interface DisplayOptions {
  preferences: GameSettings;
  selectedQuality: GameQuality | undefined;
  storedQuality: string | null;
  keys: Set<string>;
  setLanguage: (language: GameLanguage) => void;
  parkStarterCarForFirstMission: () => void;
}

export async function createDisplay(runtime: GameRuntime, options: DisplayOptions) {
  const {
    real,
    game,
    software,
    renderer,
    scene,
    camera,
    search,
    tr,
    audio,
    roadMap,
    missions,
    walkers,
    inputSource,
    startOnTitle,
    world,
    setGamePaused,
  } = runtime;
  const { preferences, selectedQuality, storedQuality, keys, parkStarterCarForFirstMission } =
    options;
  let shell: GameShell | undefined;
  let onboarding: ReturnType<typeof createOnboarding> | undefined;
  const postModule = real ? await import("../stubs/lisbon-post") : undefined;
  const picker = createQualityPicker();
  const recommendationKey = "lisboa:session-quality";
  let recommendation: string | null = null;
  try {
    recommendation = sessionStorage.getItem(recommendationKey);
  } catch {
    // No browser storage required.
  }
  const savedQuality = selectedQuality ?? postModule?.parseGraphicsQuality(storedQuality);
  const explicitQuality = postModule?.parseGraphicsQuality(search.get("gfx")) ?? savedQuality;
  let automatic = !explicitQuality && !software;
  const graphicsQuality = explicitQuality ?? automaticQuality(software, recommendation);
  const post = postModule?.createLisbonPost(renderer, scene, camera, graphicsQuality);
  if (post)
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) post.dispose();
    });
  const graphicsMode = document.querySelector<HTMLSelectElement>("#graphics-mode");
  const scaleController = createRenderScale();
  let renderScale = 1;
  function resize() {
    const width = Math.max(1, game.clientWidth);
    const height = Math.max(1, game.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (post && postModule) {
      const ratio =
        postModule.renderPixelRatio(
          post.quality,
          width,
          height,
          window.devicePixelRatio,
          software,
        ) * renderScale;
      if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    }
    renderer.setSize(width, height, false);
    post?.setSize(width, height);
  }
  function setGraphicsQuality(quality: GraphicsQuality) {
    if (!post || post.quality === quality) return;
    post.setQuality(quality);
    scaleController.reset();
    renderScale = 1;
    resize();
  }
  function applyGameSettings(settings: GameSettings) {
    const { language } = settings;
    options.setLanguage(language);
    audio?.setVolume(settings.volume);
    audio?.setLanguage(language);
    roadMap?.setLanguage(language);
    missions?.setLanguage(language);
    onboarding?.setLanguage(language);
    if (walkers)
      inputSource?.mapper.configure({
        sensitivity: walkers.DEFAULT_INPUT_MAPPING.sensitivity * settings.sensitivity,
        gamepadLookRate: walkers.DEFAULT_INPUT_MAPPING.gamepadLookRate * settings.sensitivity,
        deadzone: settings.deadzone,
        invertLookY: settings.invertY,
      });
    setGraphicsQuality(settings.quality);
    if (graphicsMode) graphicsMode.value = settings.quality;
    const pause = document.querySelector("#game-pause");
    if (pause) pause.textContent = tr("Pause", "Pausa");
    const mode = document.querySelector("#view-mode");
    if (mode)
      mode.textContent =
        mode.getAttribute("aria-pressed") === "true"
          ? tr("Street view", "Vista de rua")
          : tr("City view", "Vista da cidade");
    const cityOptions = [
      [
        "time-mode",
        "Time of day",
        "Hora do dia",
        [
          ["Morning", "Manhã"],
          ["Afternoon", "Tarde"],
          ["Sunset", "Pôr do sol"],
          ["Night", "Noite"],
        ],
      ],
      [
        "weather-mode",
        "Weather",
        "Meteorologia",
        [
          ["Clear", "Limpo"],
          ["Cloudy", "Nublado"],
          ["Rain", "Chuva"],
          ["Fog", "Nevoeiro"],
        ],
      ],
    ] as const;
    for (const [id, en, pt, choices] of cityOptions) {
      const field = document.querySelector<HTMLSelectElement>(`#${id}`);
      if (!field) continue;
      field.setAttribute("aria-label", tr(en, pt));
      choices.forEach(([en, pt], index) => {
        const option = field.options[index];
        if (option) option.textContent = tr(en, pt);
      });
    }
    const creditsLabel = document.querySelector("#credits summary");
    if (creditsLabel)
      creditsLabel.textContent = tr(
        "Map © OpenStreetMap contributors",
        "Mapa © colaboradores do OpenStreetMap",
      );
  }
  if (real) {
    const { createGameShell } = await import("../ui/game-shell");
    if (startOnTitle) {
      const { createOnboarding } = await import("../ui/onboarding");
      onboarding = createOnboarding(game, () => missions?.startDelivery() ?? false);
    }
    const initial = { ...preferences, quality: graphicsQuality };
    shell = createGameShell({
      game,
      initial,
      savedQuality,
      startOnTitle,
      sources: world?.sources ?? [],
      hasSave: () => missions?.hasSave() ?? false,
      onStart(load) {
        if (load) missions?.continueGame();
        else {
          missions?.newGame();
          parkStarterCarForFirstMission();
          onboarding?.start();
        }
      },
      onPause(paused) {
        setGamePaused(paused);
        keys.clear();
      },
      onSettings(settings, field) {
        if (field === "quality") automatic = false;
        applyGameSettings(settings);
      },
      toggleMap: () => void roadMap?.toggle(),
      closeMap() {
        if (!roadMap?.open && !roadMap?.phoneOpen) return false;
        roadMap.close();
        return true;
      },
    });
    applyGameSettings(initial);
  }
  if (post && postModule && graphicsMode) {
    graphicsMode.hidden = false;
    graphicsMode.value = post.quality;
    graphicsMode.addEventListener("change", () => {
      const next = postModule.parseGraphicsQuality(graphicsMode.value);
      if (!next) return;
      automatic = false;
      setGraphicsQuality(next);
      shell?.displayQuality(next, true);
    });
  }
  window.addEventListener("resize", resize);
  resize();

  function adapt(frameMs: number, frames: number) {
    if (post && !software && post.quality !== "cinematic" && frames > 0 && !document.hidden) {
      if (automatic && post.quality === "balanced" && picker(frameMs, renderScale)) {
        automatic = false;
        // Keep the reduced resolution. Restoring it here would cancel the
        // benefit of dropping the post passes on a GPU-bound machine.
        post.setQuality("fast");
        resize();
        if (graphicsMode) graphicsMode.value = "fast";
        shell?.displayQuality("fast", false);
        try {
          sessionStorage.setItem(recommendationKey, "fast");
        } catch {
          // Still applies for this play session.
        }
      }
      const scale = scaleController.sample(frameMs, 1000 / 60);
      if (scale !== undefined) {
        renderScale = scale;
        resize();
      }
    }
  }
  return {
    post,
    shell,
    onboarding,
    adapt,
    get renderScale() {
      return renderScale;
    },
  };
}
