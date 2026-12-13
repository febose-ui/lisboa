import { expect, it } from "vitest";
import { FencedTimer } from "./fenced-timer";

/** A fake queue: each pass enqueues GPU work, finish() advances the clock by it. */
function device(roundTripMs = 0.05) {
  let clock = 0;
  let queued = 0;
  const gl = {
    finishes: 0,
    finish() {
      gl.finishes++;
      clock += queued + roundTripMs;
      queued = 0;
    },
  };
  return {
    gl,
    enqueue: (ms: number) => (queued += ms),
    cpu: (ms: number) => (clock += ms),
    timer: new FencedTimer(gl, () => clock, 3),
  };
}

it("charges each pass its drained GPU work net of the empty round trip", () => {
  const { timer, enqueue, cpu } = device();
  timer.beginFrame();
  timer.switchTo("opaque");
  cpu(1.5); // CPU submission time is not GPU time
  enqueue(4);
  timer.switchTo("bloom");
  enqueue(0.5);
  timer.switchTo("opaque");
  enqueue(1);
  timer.endFrame();
  const snap = timer.snapshot();
  expect(snap.status).toBe("ready");
  expect(snap.passes.opaque).toBeCloseTo(5, 6);
  expect(snap.passes.bloom).toBeCloseTo(0.5, 6);
  expect(snap.totalMs).toBeCloseTo(5.5, 6);
  expect(timer.budgetFrameMs()).toBeCloseTo(5.5, 6);
});

it("does not charge work queued before the frame and keeps a bounded window", () => {
  const { timer, enqueue } = device();
  for (let i = 1; i <= 5; i++) {
    enqueue(100); // previous frame / uploads
    timer.beginFrame();
    timer.switchTo("opaque");
    enqueue(i);
    timer.endFrame();
  }
  const snap = timer.snapshot();
  expect(snap.frames).toBe(3);
  expect(snap.totalMs).toBeCloseTo(4, 6);
  expect(snap.p95Ms).toBeCloseTo(5, 6);
});

it("reports pending without frames and clears on reset", () => {
  const { timer, enqueue } = device();
  expect(timer.snapshot()).toMatchObject({ status: "pending", totalMs: null, frames: 0 });
  timer.beginFrame();
  timer.switchTo("aa");
  enqueue(2);
  timer.endFrame();
  timer.reset();
  expect(timer.snapshot().frames).toBe(0);
  expect(timer.recentFrameMs()).toBeNull();
});
