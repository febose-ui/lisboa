import { expect, it } from "vitest";
import { CpuProfile } from "./cpu-profile";
it("measures complete CPU frames instead of summing independently sorted stage costs", () => {
  const profile = new CpuProfile();
  for (let i = 100; i > 0; i--)
    profile.record({ telemetry: 0, simulation: i, streaming: 100 - i, animation: 1, submit: 2 });
  expect(profile.summary()).toMatchObject({
    count: 100,
    evicted: 0,
    simulation: { p50: 50, p95: 95, p99: 99, max: 100 },
    total: { p50: 103, p95: 103, p99: 103, max: 103 },
  });
  profile.reset();
  expect(profile.summary()).toBeNull();
});
it("evicts old samples and reports truncation on long captures", () => {
  const profile = new CpuProfile();
  const frame = { telemetry: 0, simulation: 0, streaming: 0, animation: 0, submit: 1 };
  profile.record({ ...frame, submit: 42 });
  for (let i = 0; i < 4096; i++) profile.record(frame);
  expect(profile.summary()).toMatchObject({ count: 4096, evicted: 1, total: { max: 1 } });
});
