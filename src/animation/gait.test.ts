import { describe, expect, it } from "vitest";
import { advancePhase, cycleLength, dutyFactor, gaitPose, type LegPose } from "./gait";

/** Heel, ball and ankle of a posed leg, from the joints up. */
function footOf(hips: number, { thigh, knee, foot }: LegPose) {
  const shin = thigh - knee;
  const ankle = {
    forward: 0.42 * Math.sin(thigh) + 0.41 * Math.sin(shin),
    up: hips - 0.42 * Math.cos(thigh) - 0.41 * Math.cos(shin),
  };
  const sole = shin + foot;
  const at = (ahead: number) => ({
    forward: ankle.forward + ahead * Math.cos(sole) + 0.07 * Math.sin(sole),
    up: ankle.up + ahead * Math.sin(sole) - 0.07 * Math.cos(sole),
  });
  return { heel: at(-0.085), ball: at(0.1) };
}

const SPEEDS = [0.3, 0.8, 1.1, 1.35, 1.6, 2.4, 2.9, 4, 6.2];

describe("gait", () => {
  it.each(SPEEDS)("keeps the planted foot still on the ground at %s m/s", (speed) => {
    const steps = 400;
    const duty = dutyFactor(speed);
    const perStep = cycleLength(speed) / steps;
    let worst = 0;
    let previous: ReturnType<typeof footOf> | undefined;
    for (let i = 0; i < Math.floor(duty * steps); i++) {
      const pose = gaitPose(i / steps, speed);
      const foot = footOf(pose.hips, pose.left);
      // Nothing below the ground, and something always touching it.
      const low = Math.min(foot.heel.up, foot.ball.up);
      expect(low).toBeGreaterThan(-0.006);
      expect(low).toBeLessThan(0.006);
      if (previous) {
        // Whichever end of the foot is down must move back as fast as the body moves on.
        const end = foot.heel.up < foot.ball.up ? "heel" : "ball";
        worst = Math.max(worst, Math.abs(foot[end].forward - previous[end].forward + perStep));
      }
      previous = foot;
    }
    expect(worst / perStep).toBeLessThan(0.12);
  });

  it.each(SPEEDS)("swings clear of the ground without snapping at %s m/s", (speed) => {
    const steps = 240;
    let last = gaitPose(0, speed).left;
    let lastKnee = last.knee;
    let lastThigh = last.thigh;
    for (let i = 1; i <= steps; i++) {
      const pose = gaitPose(i / steps, speed);
      last = pose.left;
      expect(last.knee).toBeGreaterThanOrEqual(0);
      expect(last.knee).toBeLessThan(2.3);
      expect(Math.abs(last.knee - lastKnee)).toBeLessThan(0.16);
      expect(Math.abs(last.thigh - lastThigh)).toBeLessThan(0.12);
      const foot = footOf(pose.hips, last);
      expect(Math.min(foot.heel.up, foot.ball.up)).toBeGreaterThan(-0.012);
      lastKnee = last.knee;
      lastThigh = last.thigh;
    }
  });

  it("walks upright, with the arms opposing the legs", () => {
    for (let i = 0; i < 40; i++) {
      const pose = gaitPose(i / 40, 1.35);
      expect(pose.hips).toBeGreaterThan(0.82);
      expect(pose.hips).toBeLessThan(0.9);
    }
    const strike = gaitPose(0, 1.35);
    expect(strike.left.thigh).toBeGreaterThan(strike.right.thigh);
    expect(strike.armLeft).toBeLessThan(strike.armRight);
  });

  it("stands still at rest and leaves the ground at a run", () => {
    const rest = gaitPose(0.3, 0);
    expect(Math.abs(rest.left.thigh - rest.right.thigh)).toBeLessThan(0.02);
    expect(advancePhase(0.4, 0, 1)).toBeCloseTo(0.4);
    expect(dutyFactor(1.35)).toBeGreaterThan(0.5);
    expect(dutyFactor(6.2)).toBeLessThan(0.5);
  });

  it("advances at the same speed limit the pose clamps to", () => {
    expect(advancePhase(0.1, 12, 0.5)).toBeCloseTo(advancePhase(0.1, 8, 0.5), 12);
    expect(cycleLength(12)).toBeCloseTo(cycleLength(8), 12);
    expect(advancePhase(0.1, -4, 0.5)).toBeCloseTo(0.1, 12);
  });
});
