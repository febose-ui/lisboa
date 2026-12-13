export interface LisboaPerfFrameTime {
  readonly p50: number;
  readonly p99: number;
  readonly over33: number;
  readonly over50: number;
  readonly average: number;
  readonly p95: number;
  readonly max: number;
}

export interface LisboaPerfSnapshot {
  readonly version: number;
  readonly bufferChanges: ReadonlyArray<{ frame: number; width: number; height: number }>;
  readonly frameSource: "webgl" | "refresh";
  readonly frames: number;
  readonly elapsedMs: number;
  readonly fps: number;
  readonly frameTimeMs: LisboaPerfFrameTime;
  readonly drawCallsPerFrame: number;
  readonly trianglesPerFrame: number;
  readonly pointsPerFrame: number;
  readonly linesPerFrame: number;
  readonly jsHeapMB: number | null;
  readonly jsHeapLimitMB: number | null;
  readonly renderer: string | null;
  readonly vendor: string | null;
  readonly softwareRendering: boolean;
  readonly hardwareComparable: boolean;
  readonly context: "scaffold-fixture" | "integrated-world" | "unknown";
  readonly longTasks: { readonly count: number; readonly totalMs: number };
  readonly running: boolean;
}

export interface LisboaPerfApi {
  readonly version: number;
  start(options?: { readonly panel?: boolean }): LisboaPerfSnapshot;
  stop(): LisboaPerfSnapshot;
  reset(): LisboaPerfSnapshot;
  snapshot(): LisboaPerfSnapshot;
  readonly panel: HTMLElement | null;
}

declare global {
  interface Window {
    LisboaPerf: LisboaPerfApi;
    __lisboaQA?: {
      readonly version?: number;
      readonly world?: "real" | "fixture";
      readonly map?: {
        readonly ready?: boolean;
        readonly roadCount?: number;
        readonly route?: { readonly points?: number; readonly distanceM?: number };
      };
      captureTopDown?: (bounds: unknown, options?: unknown) => Promise<string> | string;
    };
  }
}
