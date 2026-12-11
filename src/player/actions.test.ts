import { describe, expect, it } from "vitest";
import {
  ACTION_TUNING,
  OnFootActions,
  type ActionContext,
  type ActionInput,
  type ActionEvents,
} from "./actions";

const idle: ActionInput = { punch: false, cover: false, jump: false, moveX: 0, moveZ: 0 };
const ground: ActionContext = { grounded: true, landingSpeed: 0 };
const wall: ActionContext = {
  grounded: true,
  landingSpeed: 0,
  wall: { normalX: 0, normalZ: 1, distance: 0.6 },
};
const dt = 1 / 60;

function run(
  actions: OnFootActions,
  seconds: number,
  input: ActionInput = idle,
  context: ActionContext = ground,
): ActionEvents[] {
  const events: ActionEvents[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) events.push(actions.update(dt, input, context));
  return events;
}

function press(actions: OnFootActions, input: Partial<ActionInput>, context = ground) {
  const event = actions.update(dt, { ...idle, ...input }, context);
  actions.update(dt, idle, context);
  return event;
}

describe("on-foot actions", () => {
  it("throws one punch per press, strikes once at full extension and recovers", () => {
    const actions = new OnFootActions();
    press(actions, { punch: true });
    expect(actions.state).toBe("punch");
    expect(actions.moveScale).toBe(ACTION_TUNING.punchMoveScale);
    const events = run(actions, 0.5);
    expect(events.filter((event) => event.struck)).toHaveLength(1);
    expect(actions.state).toBe("free");
    // Holding the button does not repeat.
    const held = new OnFootActions();
    run(held, 1, { ...idle, punch: true });
    expect(held.state).toBe("free");
  });

  it("chains a second punch with the other hand when pressed late in the first", () => {
    const actions = new OnFootActions();
    press(actions, { punch: true });
    const firstHand = actions.pose().punchHand;
    run(actions, 0.22);
    press(actions, { punch: true });
    const events = run(actions, 0.6);
    expect(events.filter((event) => event.struck).length).toBe(1);
    expect(actions.pose().punchHand).toBe(-firstHand);
  });

  it("extends the arm to 1 at the strike and back to 0", () => {
    const actions = new OnFootActions();
    press(actions, { punch: true });
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      actions.update(dt, idle, ground);
      peak = Math.max(peak, actions.pose().punch);
    }
    expect(peak).toBeGreaterThan(0.95);
    expect(actions.pose().punch).toBe(0);
  });

  it("takes cover only next to a wall and slides along it", () => {
    const open = new OnFootActions();
    press(open, { cover: true });
    expect(open.state).toBe("free");

    const actions = new OnFootActions();
    const event = actions.update(dt, { ...idle, cover: true }, wall);
    expect(event.enteredCover).toBe(true);
    expect(actions.state).toBe("cover");
    // Wall normal is +Z, so movement is projected onto X and scaled.
    const move = actions.constrainMove(0.6, -0.8);
    expect(move.z).toBeCloseTo(0);
    expect(Math.abs(move.x)).toBeCloseTo(0.6 * ACTION_TUNING.coverMoveScale);
    actions.update(dt, idle, wall);
    expect(actions.pose().crouch).toBeGreaterThan(0);
  });

  it("leaves cover on a second press, a jump, pulling away or losing the wall", () => {
    const make = () => {
      const actions = new OnFootActions();
      actions.update(dt, { ...idle, cover: true }, wall);
      actions.update(dt, idle, wall);
      return actions;
    };
    const toggled = make();
    expect(toggled.update(dt, { ...idle, cover: true }, wall).leftCover).toBe(true);
    const jumped = make();
    jumped.update(dt, { ...idle, jump: true }, wall);
    expect(jumped.state).toBe("free");
    const pulled = make();
    pulled.update(dt, { ...idle, moveZ: 1 }, wall);
    expect(pulled.state).toBe("free");
    const lost = make();
    run(lost, 0.3, idle, ground);
    expect(lost.state).toBe("free");
    const kept = make();
    run(kept, 2, { ...idle, moveX: 1 }, wall);
    expect(kept.state).toBe("cover");
  });

  it("staggers and loses health on a 3–5 m drop and recovers", () => {
    const actions = new OnFootActions();
    const event = actions.update(dt, idle, { grounded: true, landingSpeed: 12.5 });
    expect(actions.state).toBe("stagger");
    expect(event.damage).toBeCloseTo(1.5 * ACTION_TUNING.landingDamagePerMps);
    expect(actions.moveScale).toBeLessThan(0.5);
    run(actions, 0.6);
    expect(actions.state).toBe("free");
    // A normal jump landing (6.2 m/s) does nothing.
    const fine = new OnFootActions();
    fine.update(dt, idle, { grounded: true, landingSpeed: 6.2 });
    expect(fine.state).toBe("free");
    expect(fine.health).toBe(ACTION_TUNING.maxHealth);
  });

  it("topples like a falling body, lies, then gets up", () => {
    const actions = new OnFootActions();
    actions.knockDown(1, 0, -1, 0, 10, 25);
    const first = actions.update(dt, idle, ground);
    expect(first.knockedDown).toBe(true);
    expect(actions.state).toBe("down");
    expect(actions.health).toBe(75);
    expect(actions.moveScale).toBe(0);
    expect(actions.constrainMove(1, 0)).toEqual({ x: 0, z: 0 });
    const angles: number[] = [];
    for (let i = 0; i < 60; i++) {
      actions.update(dt, idle, ground);
      angles.push(actions.pose().fallAngle);
    }
    // Pushed against facing: falls backwards (positive) to horizontal within a second.
    expect(Math.max(...angles)).toBeCloseTo(Math.PI / 2, 2);
    expect(angles[5]!).toBeLessThan(angles[20]!);
    const recovered = run(actions, ACTION_TUNING.lieSeconds + ACTION_TUNING.getupSeconds + 0.3);
    expect(recovered.some((event) => event.recovered)).toBe(true);
    expect(actions.state).toBe("free");
    expect(actions.pose().fallAngle).toBe(0);
  });

  it("falls forwards when pushed from behind and on a long drop", () => {
    const pushed = new OnFootActions();
    pushed.knockDown(0, -1, 0, -1, 8, 10);
    run(pushed, 1);
    expect(pushed.pose().fallAngle).toBeLessThan(-1.4);

    const dropped = new OnFootActions();
    const event = dropped.update(dt, idle, { grounded: true, landingSpeed: 16 });
    expect(event.knockedDown).toBe(true);
    expect(dropped.health).toBeCloseTo(100 - 5 * ACTION_TUNING.landingDamagePerMps);
  });

  it("stays down at zero health until revived", () => {
    const actions = new OnFootActions();
    actions.knockDown(1, 0, 1, 0, 14, 150);
    run(actions, 6);
    expect(actions.dead).toBe(true);
    expect(actions.state).toBe("down");
    actions.revive();
    expect(actions.state).toBe("free");
    expect(actions.health).toBe(ACTION_TUNING.maxHealth);
  });

  it("regenerates health after a quiet spell", () => {
    const actions = new OnFootActions();
    actions.hurt(30);
    run(actions, ACTION_TUNING.regenDelay - 0.5);
    expect(actions.health).toBe(70);
    run(actions, 5);
    expect(actions.health).toBeGreaterThan(75);
  });

  it("is deterministic", () => {
    const script = (actions: OnFootActions) => {
      const trace: number[] = [];
      press(actions, { punch: true });
      run(actions, 0.4);
      actions.knockDown(0.3, 0.9, 0, -1, 9, 12);
      for (let i = 0; i < 200; i++) {
        actions.update(dt, idle, ground);
        trace.push(actions.pose().fallAngle, actions.health);
      }
      return trace;
    };
    expect(script(new OnFootActions())).toEqual(script(new OnFootActions()));
  });
});
