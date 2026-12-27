import { Vector2 } from "three";
import budgets from "../../tools/perf/budgets.json";
import { applyAccessibility, wantsHighContrast } from "./accessibility";
import { setReduceFlashing } from "./photosensitivity";
import "../ui/accessibility.css";
import { paceFrames } from "./frame-pacing";
import { benchmarkGraphics } from "./graphics-benchmark";
import { translate } from "../ui/strings";
import { GRAPHICS_PRESETS } from "./graphics-presets";
import { CITY_CHOICES } from "../ui/play-labels";
import { useBindings } from "../player/controls";
import type { GameRuntime } from "./runtime";
import { automaticQuality, createQualityPicker } from "./render-scale";
import { createGpuScaleController } from "./render-scale-smooth";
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
  // QA throughput probe: present as fast as the browser allows at a fixed
  // scene scale, so frame intervals reveal the real cost of a frame. With
  // vsync disabled in the browser this is the only GPU cost that ANGLE
  // Metal reports without inclusive or serialising timer artefacts.
  const uncapped = search.has("qa") && search.has("uncapped");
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
  const benchmarkKey = "lisboa:benchmark:v1";
  let cached: GameQuality | undefined;
  try {
    cached = postModule?.parseGraphicsQuality(localStorage.getItem(benchmarkKey));
  } catch {
    /* optional storage */
  }
  let automatic =
    (!explicitQuality && !software) || (preferences.qualityMode === "auto" && !search.has("gfx"));
  const graphicsQuality =
    explicitQuality ??
    (software ? undefined : cached) ??
    automaticQuality(software, recommendation);
  const post = postModule?.createLisbonPost(
    renderer,
    scene,
    camera,
    graphicsQuality,
    world?.environment,
    () => runtime.play.qaFrozen,
  );
  if (post) world?.setPreset(post.quality);
  if (post)
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) post.dispose();
    });
  const graphicsMode = document.querySelector<HTMLSelectElement>("#graphics-mode");
  const sceneCeiling = () => (post && !software ? GRAPHICS_PRESETS[post.quality].renderScale : 1);
  const scaleController = createGpuScaleController(sceneCeiling());
  let frameRateCap = preferences.frameRateCap;
  const cap = () =>
    frameRateCap === "auto"
      ? GRAPHICS_PRESETS[post?.quality ?? graphicsQuality].frameRateCap
      : frameRateCap;
  let manualRenderScale = 1;
  let renderScale = 1;
  const viewport = new Vector2();
  let pausedFrameDirty = false;
  function resize() {
    const width = Math.max(1, game.clientWidth);
    const height = Math.max(1, game.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Keep the presented canvas stable while GPU load varies. Only internal
    // scene targets change size, and the final sharpen pass reconstructs
    // their image at the user-selected output resolution.
    const outputScale = manualRenderScale * sceneCeiling();
    renderScale = manualRenderScale * scaleController.current;
    if (post && postModule) {
      const ratio =
        postModule.renderPixelRatio(
          post.quality,
          width,
          height,
          window.devicePixelRatio,
          software,
        ) * outputScale;
      // setPixelRatio also calls setSize, reallocating the canvas twice
      // when the viewport and pixel ratio change in the same frame.
      // Even assigning the same width clears a WebGL canvas. Keep the
      // paused scene intact for settings edits that leave the buffer alone.
      renderer.getSize(viewport);
      if (renderer.getPixelRatio() !== ratio || viewport.x !== width || viewport.y !== height)
        renderer.setDrawingBufferSize(width, height, ratio);
    } else renderer.setSize(width, height, false);
    post?.setRenderScale(renderScale);
    post?.setSize(width, height, scaleController.relativeScale);
    // Resizing a WebGL canvas discards its image even while the world is
    // stopped. Coalesce resize and settings events until the next display tick.
    pausedFrameDirty = Boolean(inputSource?.paused);
  }
  let preparing: Promise<void> | undefined;
  function setGraphicsQuality(quality: GraphicsQuality) {
    if (!post || post.quality === quality) return;
    post.setQuality(quality);
    world?.setPreset(quality);
    scaleController.reset(sceneCeiling());
    resize();
    // The benchmark owns its camera and draws its own warm-up frames.
    // In the settings menu, submit the new variants while input is paused.
    if (!benchmarking && !software && game.dataset.state === "ready") {
      syncSun(quality);
      const pending = post.warm().catch((error: unknown) => {
        console.warn("Preset shader preparation failed", error);
      });
      preparing = pending;
      void pending.then(() => {
        if (preparing === pending) preparing = undefined;
      });
    }
  }
  let benchmarking = false;
  let syncSun: (quality: GameQuality) => void = () => {};
  async function benchmark(manual: boolean) {
    if (
      benchmarking ||
      !post ||
      software ||
      (!manual && (!automatic || cached || search.has("qa")))
    )
      return;
    benchmarking = true;
    await preparing;
    const cover = document.querySelector<HTMLElement>("#loading-shell");
    const status = document.querySelector<HTMLElement>("#loading");
    const hidden = cover?.hidden;
    const previous = status?.textContent;
    const original = post.quality;
    if (cover) cover.hidden = false;
    if (status)
      status.textContent = translate(shell?.language ?? preferences.language, "benchmarking");
    try {
      const result = await benchmarkGraphics(
        runtime,
        (id) => {
          setGraphicsQuality(id);
        },
        () => {
          const env = world?.environment?.update(runtime.clock.state, camera);
          syncSun(post.quality);
          post.render(env, false);
        },
      );
      automatic = true;
      setGraphicsQuality(result.preset);
      syncSun(result.preset);
      shell?.displayQuality(result.preset, manual, "auto");
      if (graphicsMode) graphicsMode.value = result.preset;
      game.dataset.benchmark = result.preset;
      try {
        localStorage.setItem(benchmarkKey, result.preset);
      } catch {
        /* optional storage */
      }
    } catch (error) {
      setGraphicsQuality(original);
      syncSun(original);
      console.warn("Graphics benchmark failed", error);
    } finally {
      if (cover) cover.hidden = Boolean(hidden);
      if (status) status.textContent = previous ?? "";
      benchmarking = false;
    }
  }
  function applyGameSettings(settings: GameSettings) {
    const { language } = settings;
    options.setLanguage(language);
    useBindings(settings.bindings);
    const root = document.documentElement;
    root.style.fontSize = settings.textScale * 100 + "%";
    root.dataset.reducedMotion = String(
      settings.reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    root.dataset.cameraShake = String(settings.cameraShake);
    root.dataset.headBob = String(settings.headBob);
    // A colour-vision palette always keeps the radar symbols on.
    root.dataset.accessibleMarkers = String(
      settings.accessibleMarkers || settings.colourVision !== "standard",
    );
    root.dataset.colourVision = settings.colourVision;
    root.dataset.highContrast = String(
      wantsHighContrast(settings.highContrast, (query) => window.matchMedia(query).matches),
    );
    root.style.setProperty("--caption-scale", String(settings.captionSize));
    root.style.setProperty("--caption-backdrop", String(settings.captionBackground));
    applyAccessibility(settings);
    setReduceFlashing(settings.reduceFlashing);
    root.dataset.captions = String(settings.captions);
    if (inputSource) {
      inputSource.gamepadCommands = true;
      inputSource.swapSticks = settings.swapSticks;
    }
    audio?.setVolume(settings.volume);
    audio?.setMix(settings);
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
    frameRateCap = settings.frameRateCap;
    game.dataset.frameCap = String(cap());
    manualRenderScale = settings.renderScale;
    post?.setExposureOffset(settings.brightness);
    post?.setColourLook(settings.colourLook, settings.filmGrain, settings.vignette);
    post?.setDistantBlur(settings.distantBlur);
    post?.setMotionBlurOption({
      enabled: settings.motionBlur,
      reducedMotion: root.dataset.reducedMotion === "true",
    });
    const urlAntiAliasing = search.get("aa");
    post?.setAntiAliasing(
      urlAntiAliasing === "off" ||
        urlAntiAliasing === "fxaa" ||
        urlAntiAliasing === "smaa" ||
        urlAntiAliasing === "msaa-smaa" ||
        urlAntiAliasing === "taa"
        ? urlAntiAliasing
        : settings.antiAliasing,
    );
    setGraphicsQuality(settings.quality);
    resize();
    if (graphicsMode) graphicsMode.value = settings.quality;
    const pause = document.querySelector("#game-pause");
    if (pause) pause.textContent = tr("Pause", "Pausa");
    const mode = document.querySelector("#view-mode");
    if (mode)
      mode.textContent =
        mode.getAttribute("aria-pressed") === "true"
          ? tr("Street view", "Vista de rua")
          : tr("City view", "Vista da cidade");
    for (const [id, { label, options }] of Object.entries(CITY_CHOICES)) {
      const field = document.querySelector<HTMLSelectElement>(`#${id}`);
      if (!field) continue;
      field.setAttribute("aria-label", tr(label[0], label[1]));
      for (const [value, [en, pt]] of Object.entries(options)) {
        const option = field.querySelector<HTMLOptionElement>(`option[value="${value}"]`);
        if (option) option.textContent = tr(en, pt);
      }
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
      onBenchmark() {
        void benchmark(true);
      },
      onSettings(settings, field) {
        if (field === "quality" || settings.qualityMode === "custom") automatic = false;
        applyGameSettings(settings);
      },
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
  let pixelRatioQuery: MediaQueryList | undefined;
  function watchDevicePixelRatio() {
    pixelRatioQuery?.removeEventListener("change", devicePixelRatioChanged);
    pixelRatioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    pixelRatioQuery.addEventListener("change", devicePixelRatioChanged);
  }
  function devicePixelRatioChanged() {
    resize();
    watchDevicePixelRatio();
  }
  window.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);
  watchDevicePixelRatio();
  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    game.dataset.contextLost = "true";
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    delete game.dataset.contextLost;
    post?.contextRestored();
    resize();
  });
  resize();

  function adapt(frameMs: number, frames: number, paused = false) {
    // A serialised profiling frame includes deliberate readback stalls.
    // Neither the fallback picker nor dynamic resolution should learn from it.
    // A QA readback run stalls on purpose too, and a resize mid-run would
    // discard the temporal history it is measuring.
    if (
      post &&
      !software &&
      !uncapped &&
      frames > 0 &&
      !document.hidden &&
      !post.profilingStall &&
      !runtime.play.qaMeasuring
    ) {
      if (
        cap() !== 30 &&
        automatic &&
        (post.quality === "ultra" || post.quality === "high" || post.quality === "medium") &&
        picker(frameMs, renderScale)
      ) {
        automatic = false;
        const fallback = post.quality === "ultra" || post.quality === "high" ? "medium" : "low";
        // Keep the reduced resolution. Restoring it here would cancel the
        // benefit of dropping the costly passes on a GPU-bound machine.
        post.setQuality(fallback);
        world?.setPreset(fallback);
        scaleController.reset(sceneCeiling(), scaleController.current);
        resize();
        if (graphicsMode) graphicsMode.value = fallback;
        shell?.displayQuality(fallback, false);
        try {
          sessionStorage.setItem(recommendationKey, fallback);
        } catch {
          // Still applies for this play session.
        }
      }
      const priorScale = scaleController.current;
      const scale = scaleController.sample(
        cap() === 30 ? frameMs * 0.5 : frameMs,
        post.gpuMs,
        budgets.visualCapture.presets[post.quality].maxGpuMs,
        paused,
      );
      if (scale !== priorScale) resize();
    }
  }
  function preparePhotoCapture(scale = 1) {
    if (!post || !postModule) return () => {};
    const width = Math.max(1, game.clientWidth);
    const height = Math.max(1, game.clientHeight);
    const baseRatio = postModule.renderPixelRatio(
      post.quality,
      width,
      height,
      window.devicePixelRatio,
      software,
    );
    const previousRatio = renderer.getPixelRatio();
    const captureRatio = baseRatio * Math.max(1, Math.min(1.5, scale));
    renderer.setPixelRatio(captureRatio);
    post.setRenderScale(Math.max(1, Math.min(1.5, scale)));
    post.setSize(width, height);
    return () => {
      renderer.setPixelRatio(previousRatio);
      post.setRenderScale(renderScale);
      post.setSize(width, height, scaleController.relativeScale);
    };
  }
  return {
    post,
    shell,
    onboarding,
    adapt,
    schedule: (frame: (time: number) => void) => (uncapped ? frame : paceFrames(frame, cap)),
    preparePhotoCapture,
    paintPaused() {
      if (!pausedFrameDirty || !post) return;
      pausedFrameDirty = false;
      post.render(world?.environment?.state, false);
      if (search.has("qa"))
        game.dataset.pausedViewport = renderer.domElement.width + "x" + renderer.domElement.height;
    },
    get preparingGraphics() {
      return benchmarking || preparing !== undefined;
    },
    async warmScene(sync: (quality: GameQuality) => void) {
      // The sky probe changes the environment defines of every PBR material.
      // Set it up before compiling or the first frame will link a second set.
      const { spawn, traffic, crowd, transit, landmarks } = runtime;
      camera.position.set(spawn.x, spawn.y + 2, spawn.z + 5);
      camera.lookAt(spawn.x, spawn.y + 1, spawn.z);
      camera.updateMatrixWorld();
      const environment = world?.environment?.update(runtime.clock.state, camera);
      runtime.motors?.setVehicleEnvironment(scene.environment);
      sync(post?.quality ?? "medium");
      world?.details?.update(environment?.daylight ?? 1);
      world?.updateBuildingLight(environment?.daylight ?? 1, environment?.sunDirection);
      landmarks?.refresh(spawn);
      crowd?.update(
        0,
        spawn,
        [],
        traffic?.crossingOpen,
        transit?.streetVehicles(false),
        transit?.tramPlatforms,
      );
      world?.updateDistantVisibility(camera);
      crowd?.render(spawn, 0, camera);
      renderer.shadowMap.needsUpdate = true;
      const { prepareCityPrograms } = await import("../rendering/city-programs");
      const release = prepareCityPrograms(scene, world?.clusters);
      try {
        if (post) await post.warm();
        else await renderer.compileAsync(scene, camera);
        world?.retainPrograms();
      } finally {
        release();
      }
      if (post) post.render(environment);
      else renderer.render(scene, camera);
    },
    firstBenchmark(sync: (quality: GameQuality) => void) {
      syncSun = sync;
      return benchmark(false);
    },
    get renderScale() {
      return renderScale;
    },
  };
}
