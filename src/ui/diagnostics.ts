import { translate } from "./strings";
import type { MapDiagnostics } from "./types";
import { routeDiagnostics, type RoutePlan } from "./route";

/**
 * W15 integration surface, as documented in `tests/e2e/README.md`:
 *
 * - `#game[data-map="ready"]` once the road map has rendered.
 * - `#game[data-route='{"points":42,"distanceM":1830.5}']` for the active route.
 * - `window.__lisboaQA.map = { ready, roadCount, route }` as an equivalent hook.
 *
 * The publisher only owns the `map` key of `__lisboaQA`; anything the lead or
 * other workers put there (for example `captureTopDown`) is preserved.
 */

export interface QaHost {
  __lisboaQA?: Record<string, unknown>;
}

export interface PublishOptions {
  readonly element: HTMLElement | null;
  readonly roadCount: number;
  readonly plan: RoutePlan | null;
  readonly ready?: boolean;
}

export interface DiagnosticsPublisher {
  publish(options: PublishOptions): MapDiagnostics;
  /** Preserve `captureTopDown` (or another hook) without touching `map`. */
  setCapture(
    capture: ((bounds: unknown, options?: unknown) => Promise<string> | string) | null,
  ): void;
  dispose(): void;
}

function defaultHost(): QaHost | null {
  return typeof window === "undefined" ? null : (window as unknown as QaHost);
}

export function createDiagnosticsPublisher(host = defaultHost()): DiagnosticsPublisher {
  let ownedMap: MapDiagnostics | null = null;
  let previousCapture: unknown;
  let installedCapture: unknown;
  let captureOwned = false;

  const setCapture: DiagnosticsPublisher["setCapture"] = (capture) => {
    if (!host) return;
    const previous = (host.__lisboaQA ??= {});
    if (capture) {
      if (!captureOwned) {
        previousCapture = previous.captureTopDown;
        captureOwned = true;
      }
      installedCapture = capture;
      previous.captureTopDown = capture;
      return;
    }
    if (!captureOwned) return;
    if (previous.captureTopDown !== installedCapture) {
      // Another writer replaced the hook after us; leave theirs in place.
      previousCapture = undefined;
      installedCapture = undefined;
      captureOwned = false;
      return;
    }
    if (previousCapture === undefined) delete previous.captureTopDown;
    else previous.captureTopDown = previousCapture;
    previousCapture = undefined;
    installedCapture = undefined;
    captureOwned = false;
  };

  return {
    publish({ element, roadCount, plan, ready = true }) {
      const route = routeDiagnostics(plan);
      const diagnostics: MapDiagnostics = { ready, roadCount, route };
      ownedMap = diagnostics;

      if (element) {
        if (ready) element.setAttribute("data-map", "ready");
        else element.removeAttribute("data-map");
        if (route) element.setAttribute("data-route", JSON.stringify(route));
        else element.removeAttribute("data-route");
      }

      if (host) {
        // Spreading the host would turn the game's live getters into frozen snapshots.
        (host.__lisboaQA ??= {}).map = diagnostics;
      }
      return diagnostics;
    },

    setCapture,

    dispose() {
      if (host && ownedMap) {
        if (host.__lisboaQA?.map === ownedMap) delete host.__lisboaQA.map;
        ownedMap = null;
      }
      setCapture(null);
    },
  };
}

/** Text-only profiler for the opt-in QA view. Reuses one element across updates. */
export function mountRenderDiagnostics(
  read: () => ReturnType<import("../rendering/render-profile").RenderProfile["snapshot"]> & {
    calls: number;
    triangles: number;
    programs: number;
  },
) {
  const panel = document.createElement("pre");
  panel.id = "render-diagnostics";
  panel.style.cssText =
    "position:fixed;right:12px;top:12px;z-index:10000;pointer-events:none;background:#071e2bf0;color:#fffcf2;padding:14px;font:14px/1.5 monospace";
  document.body.append(panel);
  const rows = (values: Record<string, number>) =>
    Object.entries(values).map(([name, value]) => name.padEnd(16) + value.toFixed(2) + " ms");
  const update = () => {
    const { cpuMs, gpu, calls, triangles, programs, textureMB } = read();
    const locale = document.documentElement.lang === "pt-PT" ? "pt-PT" : "en";
    panel.textContent = [
      "CPU",
      ...rows(cpuMs),
      "GPU " +
        (gpu.totalMs === null
          ? translate(
              locale,
              gpu.status === "unavailable" ? "profileUnavailable" : "profilePending",
            )
          : gpu.totalMs.toFixed(2) + " ms"),
      ...(!gpu.exclusive && gpu.totalMs !== null ? [translate(locale, "profileInclusive")] : []),
      ...rows(gpu.passes),
      translate(locale, "profileDraws", { calls, triangles }),
      translate(locale, "profilePrograms", { count: programs, size: textureMB.toFixed(1) }),
    ].join("\n");
  };
  update();
  const timer = window.setInterval(update, 500);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      window.clearInterval(timer);
      panel.remove();
    }
  });
}
