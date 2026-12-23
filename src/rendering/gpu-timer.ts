/** One frame owns a group of non-overlapping queries. Publish only complete groups. */
interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}
type QueryDevice = Pick<
  WebGL2RenderingContext,
  | "getExtension"
  | "getParameter"
  | "createQuery"
  | "deleteQuery"
  | "beginQuery"
  | "endQuery"
  | "getQueryParameter"
  | "QUERY_RESULT"
  | "QUERY_RESULT_AVAILABLE"
>;
type Sample = Record<string, number>;
type Interval = { name: string; query: WebGLQuery };
type Batch = { intervals: Interval[]; valid: boolean };

/**
 * ANGLE's Metal backend resolves TIME_ELAPSED from command-buffer spans. An 8x8
 * draw issued after a full-screen pass inherits that pass's duration, and whole
 * frames read at or above the vsync interval while every deadline is met (see
 * docs/perf/r1-query-calibration.json). Such readings remain useful as relative
 * profiler data but must not drive budgets, resolution or preset choice.
 */
export function exclusiveGpuTiming(renderer: string) {
  return !/ANGLE\b.*\bMetal\b/i.test(renderer);
}

export function rendererName(gl: Pick<WebGL2RenderingContext, "getExtension" | "getParameter">) {
  try {
    const info = gl.getExtension("WEBGL_debug_renderer_info") as {
      UNMASKED_RENDERER_WEBGL: number;
    } | null;
    const name: unknown = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : undefined;
    return typeof name === "string" ? name : "";
  } catch {
    return "";
  }
}

export function gpuStatistics(samples: readonly Sample[]) {
  // Metal can charge several queries for the same command buffer. Measure
  // whole frames independently rather than treating those intervals as additive.
  const sums: Sample = {};
  let passFrames = 0;
  let totalFrames = 0;
  let total = 0;
  for (const sample of samples) {
    if (sample.frame !== undefined) {
      total += sample.frame;
      totalFrames++;
    } else {
      passFrames++;
      for (const [name, value] of Object.entries(sample)) sums[name] = (sums[name] ?? 0) + value;
    }
  }
  for (const name of Object.keys(sums)) sums[name] = sums[name]! / passFrames;
  return {
    frames: passFrames,
    totalFrames,
    passes: sums,
    totalMs: totalFrames ? total / totalFrames : null,
  };
}

export class GpuTimer {
  private readonly extension: TimerExtension | null;
  private readonly pool: WebGLQuery[] = [];
  private readonly pending: Batch[] = [];
  private readonly history: Sample[] = [];
  private batch?: Batch;
  private active?: string;
  private wholeFrame = false;
  private allocated = 0;
  private disposed = false;
  /** False when the backend reports inclusive command-buffer spans. */
  readonly exclusive: boolean;
  constructor(
    private readonly gl: QueryDevice,
    private readonly capacity = 256,
    private readonly windowSize = 120,
    exclusive = exclusiveGpuTiming(rendererName(gl)),
  ) {
    this.extension = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    this.exclusive = exclusive;
  }
  get supported() {
    return Boolean(this.extension) && !this.disposed;
  }
  beginFrame(wholeFrame = false) {
    if (!this.extension || this.disposed) return;
    this.endFrame();
    if (this.gl.getParameter(this.extension.GPU_DISJOINT_EXT)) this.clear();
    else this.poll();
    this.batch = { intervals: [], valid: true };
    this.wholeFrame = wholeFrame;
  }
  switchTo(name?: string) {
    if (name && this.wholeFrame) name = "frame";
    const batch = this.batch;
    if (!this.extension || !batch || this.active === name) return;
    const target = this.extension.TIME_ELAPSED_EXT;
    if (this.active) this.gl.endQuery(target);
    this.active = undefined;
    if (!name || !batch.valid) return;
    let query = this.pool.pop();
    if (!query && this.allocated < this.capacity) {
      query = this.gl.createQuery() ?? undefined;
      if (query) this.allocated++;
    }
    if (!query) {
      batch.valid = false;
      return;
    }
    this.gl.beginQuery(target, query);
    this.active = name;
    batch.intervals.push({ query, name });
  }
  endFrame() {
    this.switchTo();
    if (this.batch?.intervals.length) this.pending.push(this.batch);
    this.batch = undefined;
  }
  private poll() {
    while (this.pending.length) {
      const batch = this.pending[0]!;
      if (
        !batch.intervals.every(({ query }) =>
          this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE),
        )
      )
        return;
      this.pending.shift();
      const sample: Sample = {};
      for (const { name, query } of batch.intervals) {
        if (batch.valid)
          sample[name] =
            (sample[name] ?? 0) + this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) / 1e6;
        this.pool.push(query);
      }
      if (batch.valid) {
        this.history.push(sample);
        if (this.history.length > this.windowSize) this.history.shift();
      }
    }
  }
  recentFrameMs() {
    let count = 0,
      total = 0;
    for (let i = this.history.length - 1; i >= 0 && count < 4; i--) {
      const ms = this.history[i]!.frame;
      if (ms !== undefined) {
        count++;
        total += ms;
      }
    }
    return count ? total / count : null;
  }
  /** Whole-frame GPU time fit for budget control, or null when it cannot be trusted. */
  budgetFrameMs() {
    return this.exclusive ? this.recentFrameMs() : null;
  }
  snapshot() {
    return {
      status: !this.supported ? "unavailable" : this.history.length ? "ready" : "pending",
      exclusive: this.exclusive,
      ...gpuStatistics(this.history),
    };
  }
  reset() {
    this.history.length = 0;
    for (const batch of this.pending) batch.valid = false;
    if (this.batch) this.batch.valid = false;
  }
  private clear() {
    for (const batch of this.pending)
      for (const { query } of batch.intervals) this.gl.deleteQuery(query);
    this.pending.length = 0;
    this.allocated = this.pool.length;
    this.history.length = 0;
  }
  dispose() {
    this.endFrame();
    this.clear();
    for (const query of this.pool) this.gl.deleteQuery(query);
    this.pool.length = 0;
    this.disposed = true;
  }
}
