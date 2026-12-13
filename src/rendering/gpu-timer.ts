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

export function gpuStatistics(samples: readonly Sample[]) {
  const sums: Sample = {};
  for (const frame of samples)
    for (const [name, value] of Object.entries(frame)) sums[name] = (sums[name] ?? 0) + value;
  for (const name of Object.keys(sums)) sums[name] = sums[name]! / samples.length;
  return {
    frames: samples.length,
    passes: sums,
    totalMs: samples.length ? Object.values(sums).reduce((a, b) => a + b, 0) : null,
  };
}

export class GpuTimer {
  private readonly extension: TimerExtension | null;
  private readonly pool: WebGLQuery[] = [];
  private readonly pending: Batch[] = [];
  private readonly history: Sample[] = [];
  private batch?: Batch;
  private active?: string;
  private allocated = 0;
  private disposed = false;
  constructor(
    private readonly gl: QueryDevice,
    private readonly capacity = 256,
    private readonly windowSize = 120,
  ) {
    this.extension = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }
  get supported() {
    return Boolean(this.extension) && !this.disposed;
  }
  beginFrame() {
    if (!this.extension || this.disposed) return;
    this.endFrame();
    if (this.gl.getParameter(this.extension.GPU_DISJOINT_EXT)) this.clear();
    else this.poll();
    this.batch = { intervals: [], valid: true };
  }
  switchTo(name?: string) {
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
  snapshot() {
    return {
      status: !this.supported ? "unavailable" : this.history.length ? "ready" : "pending",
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
