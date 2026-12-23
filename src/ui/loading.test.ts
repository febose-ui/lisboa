import { describe, expect, it } from "vitest";
import { isLoadingError, loadingDetail, loadingProgress } from "./loading";

describe("loading screen logic", () => {
  it("computes determinate and indeterminate progress", () => {
    expect(loadingProgress(0, 0)).toEqual({ loaded: 0, pending: 0, fraction: null });
    expect(loadingProgress(0, 3)).toEqual({ loaded: 0, pending: 3, fraction: null });
    expect(loadingProgress(3, 1)).toEqual({ loaded: 3, pending: 1, fraction: 0.75 });
    expect(loadingProgress(4, 0)).toEqual({ loaded: 4, pending: 0, fraction: 1 });
    expect(loadingProgress(-2, Number.NaN)).toEqual({ loaded: 0, pending: 0, fraction: null });
  });

  it("formats tile progress in both locales", () => {
    expect(loadingDetail(loadingProgress(0, 0), "en")).toBe("");
    expect(loadingDetail(loadingProgress(2, 3), "en")).toBe("2 loaded · 3 loading");
    expect(loadingDetail(loadingProgress(2, 3), "pt-PT")).toBe("2 carregados · 3 a carregar");
    expect(loadingDetail(loadingProgress(5, 0), "en")).toBe("5 tiles loaded");
    expect(loadingDetail(loadingProgress(5, 0), "pt-PT")).toBe("5 mosaicos carregados");
  });

  it("recognises the boot error message in both locales", () => {
    expect(isLoadingError("Lisboa couldn’t load. Check your connection and try again.")).toBe(true);
    expect(isLoadingError("Lisboa couldn't load. Check your connection and try again.")).toBe(true);
    expect(isLoadingError("Não foi possível carregar Lisboa. Verifique a ligação.")).toBe(true);
    expect(isLoadingError("Loading Lisboa…")).toBe(false);
    expect(isLoadingError("")).toBe(false);
  });
});
