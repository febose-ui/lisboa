import { currentLocale } from "./i18n";
import { subscribePreferences } from "./preferences";
import { translate, type Locale } from "./strings";

export interface LoadingProgress {
  readonly loaded: number;
  readonly pending: number;
  /** `null` while nothing has been requested yet (indeterminate bar). */
  readonly fraction: number | null;
}

export function loadingProgress(loaded: number, pending: number): LoadingProgress {
  const safeLoaded = Number.isFinite(loaded) ? Math.max(0, Math.floor(loaded)) : 0;
  const safePending = Number.isFinite(pending) ? Math.max(0, Math.floor(pending)) : 0;
  const total = safeLoaded + safePending;
  return {
    loaded: safeLoaded,
    pending: safePending,
    fraction: safeLoaded > 0 && total > 0 ? safeLoaded / total : null,
  };
}

export function loadingDetail(progress: LoadingProgress, locale: Locale): string {
  if (progress.pending > 0) {
    return translate(locale, "loadingTilesPending", {
      loaded: progress.loaded,
      pending: progress.pending,
    });
  }
  if (progress.loaded > 0) {
    return translate(locale, "loadingTiles", { loaded: progress.loaded });
  }
  return "";
}

export function isLoadingError(text: string): boolean {
  return (
    text.includes("couldn’t load") ||
    text.includes("couldn't load") ||
    text.includes("Não foi possível carregar")
  );
}

export interface LoadingScreenOptions {
  /** The `#loading` status element the game writes its status text into. */
  readonly element: HTMLElement;
  readonly screen?: HTMLElement | null;
  readonly progressBar?: HTMLElement | null;
  readonly detail?: HTMLElement | null;
  readonly fallback?: HTMLElement | null;
  readonly locale?: () => Locale;
  readonly getProgress?: () => { readonly loaded: number; readonly pending: number } | null;
  readonly pollMs?: number;
}

export interface LoadingScreenHandle {
  update(): void;
  setStatus(text: string, detail?: string): void;
  setProgress(loaded: number, pending: number): void;
  fail(message?: string): void;
  hide(): void;
  show(): void;
  dispose(): void;
}

export function createLoadingScreen(options: LoadingScreenOptions): LoadingScreenHandle {
  const { element } = options;
  const screen =
    options.screen ??
    element.closest<HTMLElement>("#loading-screen") ??
    document.querySelector<HTMLElement>("#loading-screen");
  const progressBar =
    options.progressBar ?? screen?.querySelector<HTMLElement>(".loading-progress") ?? null;
  const detail = options.detail ?? screen?.querySelector<HTMLElement>("#loading-detail") ?? null;
  const fallback =
    options.fallback ?? screen?.querySelector<HTMLElement>(".loading-fallback") ?? null;
  const locale = options.locale ?? currentLocale;
  const pollMs = options.pollMs ?? 160;
  let timer: ReturnType<typeof setInterval> | undefined;
  let disposed = false;

  const stopPolling = (): void => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  const setProgress = (loaded: number, pending: number): void => {
    const progress = loadingProgress(loaded, pending);
    if (progressBar) {
      progressBar.classList.toggle("indeterminate", progress.fraction === null);
      if (progress.fraction === null) {
        progressBar.removeAttribute("aria-valuenow");
        progressBar.style.removeProperty("--progress");
      } else {
        const percent = Math.round(progress.fraction * 100);
        progressBar.setAttribute("aria-valuenow", String(percent));
        progressBar.style.setProperty("--progress", `${percent}%`);
      }
    }
    if (detail) detail.textContent = loadingDetail(progress, locale());
  };

  const update = (): void => {
    if (disposed) return;
    if (screen) screen.hidden = element.hidden;
    if (element.hidden) {
      stopPolling();
      return;
    }
    const error =
      Boolean(element.querySelector("button")) || isLoadingError(element.textContent ?? "");
    screen?.classList.toggle("error", error);
    if (error) {
      if (progressBar) progressBar.hidden = true;
      if (fallback) fallback.hidden = false;
      if (detail) detail.textContent = translate(locale(), "loadingErrorDetail");
      stopPolling();
      return;
    }
    if (fallback) fallback.hidden = true;
    if (progressBar) progressBar.hidden = false;
    const next = options.getProgress?.();
    if (next) setProgress(next.loaded, next.pending);
    else if (detail) detail.textContent = "";
  };

  const ensureRetry = (): void => {
    if (element.querySelector("button")) return;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => location.reload());
    element.append(retry);
  };

  const fail = (message?: string): void => {
    if (message !== undefined) element.textContent = message;
    element.hidden = false;
    if (screen) screen.hidden = false;
    ensureRetry();
    update();
  };

  const unsubscribe = subscribePreferences(() => update());
  const start = (): void => {
    update();
    if (timer === undefined && !disposed) timer = setInterval(update, pollMs);
  };
  start();

  return {
    update,
    setStatus(text, nextDetail) {
      element.textContent = text;
      if (detail && nextDetail !== undefined) detail.textContent = nextDetail;
      update();
    },
    setProgress,
    fail,
    hide() {
      element.hidden = true;
      if (screen) screen.hidden = true;
      stopPolling();
    },
    show() {
      element.hidden = false;
      if (screen) screen.hidden = false;
      update();
      if (timer === undefined && !disposed) timer = setInterval(update, pollMs);
    },
    dispose() {
      disposed = true;
      stopPolling();
      unsubscribe();
    },
  };
}
