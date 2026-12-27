const stages = ["simulation", "streaming", "animation", "submit", "telemetry"] as const;
export type CpuStage = (typeof stages)[number];
type Row = Record<CpuStage, number>;

/** Frame work excludes waiting for the next RAF. Quantiles are computed only
 * on explicit QA reads, never on a frame or in the live overlay. */
export class CpuProfile {
  private cursor = 0;
  private frames = 0;
  private readonly data = new Float64Array(4096 * (stages.length + 1));
  constructor(private readonly onReset?: () => void) {}
  reset() {
    this.frames = this.cursor = 0;
    this.onReset?.();
  }
  record(row: Row) {
    let total = 0;
    for (const stage of stages) {
      const value = row[stage];
      this.data[this.cursor++] = value;
      total += value;
    }
    this.data[this.cursor++] = total;
    if (this.cursor === this.data.length) this.cursor = 0;
    this.frames++;
  }
  summary() {
    const stride = stages.length + 1;
    const count = Math.min(this.frames, this.data.length / stride);
    if (!count) return null;
    const column = (offset: number) => {
      const values = new Float64Array(count);
      for (let i = 0; i < count; i++) values[i] = this.data[i * stride + offset]!;
      values.sort();
      const p = (fraction: number) => Number(values[Math.ceil(fraction * count) - 1]!.toFixed(3));
      return { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) };
    };
    return {
      count,
      evicted: this.frames - count,
      ...Object.fromEntries(stages.map((stage, index) => [stage, column(index)])),
      total: column(stages.length),
    };
  }
}
