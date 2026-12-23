/**
 * Serialised GPU timing for backends whose elapsed-time queries are inclusive
 * (ANGLE Metal, see exclusiveGpuTiming). At every pass boundary the profiler
 * drains the queue (readbackFence) and charges the wait to the pass that just
 * ended. An immediate second finish measures the empty round trip, which is
 * subtracted. Stalling the pipeline changes frame pacing, so this runs only in
 * a dedicated QA window, never during a frame-time measurement.
 */
export interface FenceDevice {
  finish(): void;
}

/**
 * Chromium implements WebGL finish() as a flush, so it never waits for the
 * GPU. A one-pixel readback from a private renderbuffer does: the read cannot
 * complete before every earlier command in the queue. Bindings are restored
 * so three.js's state cache stays valid.
 */
export function readbackFence(gl: WebGL2RenderingContext): FenceDevice {
  let framebuffer: WebGLFramebuffer | null = null;
  const pixel = new Uint8Array(4);
  return {
    finish() {
      const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      if (!framebuffer) {
        const renderbuffer = gl.getParameter(gl.RENDERBUFFER_BINDING) as WebGLRenderbuffer | null;
        const storage = gl.createRenderbuffer();
        framebuffer = gl.createFramebuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, storage);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
        gl.framebufferRenderbuffer(
          gl.READ_FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.RENDERBUFFER,
          storage,
        );
        gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    },
  };
}

type Sample = { passes: Record<string, number>; total: number };

export class FencedTimer {
  private readonly history: Sample[] = [];
  private current?: Sample;
  private active?: string;
  constructor(
    private readonly gl: FenceDevice,
    private readonly now: () => number = () => performance.now(),
    private readonly windowSize = 240,
  ) {}
  readonly supported = true;
  readonly exclusive = true;

  /** Wait for queued work; return the wait net of an empty round trip. */
  private drain() {
    const start = this.now();
    this.gl.finish();
    const waited = this.now() - start;
    const idle = this.now();
    this.gl.finish();
    return Math.max(0, waited - (this.now() - idle));
  }
  beginFrame() {
    this.endFrame();
    // Work queued before the frame (uploads, previous frame) is not charged.
    this.gl.finish();
    this.current = { passes: {}, total: 0 };
  }
  switchTo(name?: string) {
    const sample = this.current;
    if (!sample || this.active === name) return;
    if (this.active) {
      const cost = this.drain();
      sample.passes[this.active] = (sample.passes[this.active] ?? 0) + cost;
      sample.total += cost;
    }
    this.active = name;
  }
  endFrame() {
    this.switchTo();
    if (this.current && Object.keys(this.current.passes).length) {
      this.history.push(this.current);
      if (this.history.length > this.windowSize) this.history.shift();
    }
    this.current = undefined;
  }
  recentFrameMs() {
    const recent = this.history.slice(-4);
    return recent.length ? recent.reduce((sum, s) => sum + s.total, 0) / recent.length : null;
  }
  budgetFrameMs() {
    return this.recentFrameMs();
  }
  reset() {
    this.history.length = 0;
    this.current = undefined;
    this.active = undefined;
  }
  snapshot() {
    const frames = this.history.length;
    const passes: Record<string, number> = {};
    let total = 0;
    for (const sample of this.history) {
      total += sample.total;
      for (const [name, cost] of Object.entries(sample.passes))
        passes[name] = (passes[name] ?? 0) + cost;
    }
    for (const name of Object.keys(passes)) passes[name] = passes[name]! / frames;
    const totals = this.history.map((s) => s.total).sort((a, b) => a - b);
    // The slowest frame's breakdown names the pass behind a spike.
    const worst = this.history.reduce<Sample | undefined>(
      (slowest, sample) => (!slowest || sample.total > slowest.total ? sample : slowest),
      undefined,
    );
    return {
      status: frames ? "ready" : "pending",
      method: "fenced" as const,
      exclusive: true,
      frames,
      totalFrames: frames,
      passes,
      totalMs: frames ? total / frames : null,
      p95Ms: frames ? totals[Math.ceil(frames * 0.95) - 1]! : null,
      worst: worst ? { totalMs: worst.total, passes: { ...worst.passes } } : null,
      /** Per-frame totals, oldest first, for matching spikes to traces. */
      series: this.history.map((sample) => Math.round(sample.total * 100) / 100),
    };
  }
  dispose() {
    this.reset();
  }
}
