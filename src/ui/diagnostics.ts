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
    const previous = host.__lisboaQA ?? {};
    if (capture) {
      if (!captureOwned) {
        previousCapture = previous.captureTopDown;
        captureOwned = true;
      }
      installedCapture = capture;
      host.__lisboaQA = { ...previous, captureTopDown: capture };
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
    const next: Record<string, unknown> = { ...previous };
    if (previousCapture === undefined) delete next.captureTopDown;
    else next.captureTopDown = previousCapture;
    host.__lisboaQA = next;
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
        const previous = host.__lisboaQA ?? {};
        host.__lisboaQA = { ...previous, map: diagnostics };
      }
      return diagnostics;
    },

    setCapture,

    dispose() {
      if (host && ownedMap) {
        const previous = host.__lisboaQA ?? {};
        if (previous.map === ownedMap) {
          const next: Record<string, unknown> = { ...previous };
          delete next.map;
          host.__lisboaQA = next;
        }
        ownedMap = null;
      }
      setCapture(null);
    },
  };
}
