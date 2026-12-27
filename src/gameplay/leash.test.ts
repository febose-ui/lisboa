import { expect, it } from "vitest";
import { BoxGeometry, PlaneGeometry } from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { createStreetPhysics } from "../stubs/lisbon-motion";
import { Leash, radius, reach } from "./leash";
import { createLeashView } from "./leash-view";

const p = { x: 0, y: 0, z: 0 };
function start() {
  const ball = new Leash(() => 0);
  ball.reset(p, 0);
  return ball;
}
it("limits 3D reach and rebounds inward without losing the kick to key repeat", () => {
  const ball = start();
  ball.kick(0);
  ball.kick(Math.PI);
  expect(ball.velocity.z).toBeLessThan(0);
  let taut = false;
  for (let i = 0; i < 120; i++) {
    ball.step(p, 0);
    const d = ball.position.distanceTo(ball.anchor);
    expect(d).toBeLessThanOrEqual(reach + 1e-8);
    if (d >= reach - 1e-8) {
      taut = true;
      expect(ball.velocity.z).toBeGreaterThan(0);
    }
  }
  expect(taut).toBe(true);
});
it("bounces once per contact and settles on the ground", () => {
  const ball = start();
  ball.position.y = 1;
  ball.velocity.y = -6;
  let bounced = false;
  for (let i = 0; i < 180; i++) {
    ball.step(p, 0);
    expect(ball.position.y).toBeGreaterThanOrEqual(radius);
    if (ball.velocity.y > 1) bounced = true;
  }
  expect(bounced).toBe(true);
  expect(ball.position.y).toBe(radius);
  expect(ball.velocity.y).toBe(0);
});
it("recalls to the new heading and clears momentum after a teleport or invalid state", () => {
  const ball = start();
  ball.kick(0);
  for (let i = 0; i < 10; i++) ball.step(p, 0);
  ball.recall();
  for (let i = 0; i < 45; i++) ball.step(p, Math.PI);
  expect(ball.state).toBe("Ready");
  expect(ball.position.z).toBeCloseTo(0.74, 1);
  ball.kick(0);
  ball.step({ ...p, x: 500 }, 0);
  expect(ball.position.x).toBeCloseTo(500.46);
  expect(ball.velocity.length()).toBe(0);
  ball.velocity.y = NaN;
  ball.step({ ...p, x: 500 }, 0);
  expect(ball.velocity.length()).toBe(0);
});
it("sweeps the sphere against a thin Lisbon building collider", async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const street = createStreetPhysics(
      RAPIER as unknown as typeof import("@dimforge/rapier3d"),
      world as unknown as import("@dimforge/rapier3d").World,
    );
    const ground = new PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
    street.add("0,0", ground, 6, new BoxGeometry(8, 5, 0.02).translate(0, 1, -2));
    world.step();
    const ball = new Leash(() => 0, street.ballSweep(radius));
    ball.reset(p, 0);
    ball.kick(0);
    for (let i = 0; i < 8; i++) ball.step(p, 0);
    expect(ball.position.z).toBeGreaterThanOrEqual(-1.99 + radius - 0.001);
    expect(ball.velocity.z).toBeGreaterThan(0);
  } finally {
    world.free();
  }
});
it("drops back to the feet when the grip is less than a ball radius from a wall", async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const street = createStreetPhysics(
      RAPIER as unknown as typeof import("@dimforge/rapier3d"),
      world as unknown as import("@dimforge/rapier3d").World,
    );
    street.add(
      "0,0",
      new PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
      6,
      new BoxGeometry(8, 5, 0.02).translate(0, 1, -0.345),
    );
    world.step();
    const ball = new Leash(() => 0, street.ballSweep(radius));
    ball.reset(p, 0);
    for (let i = 0; i < 60; i++) ball.step(p, 0);
    expect(ball.state).toBe("Ready");
    expect(ball.position.z).toBeGreaterThanOrEqual(-0.335 + radius - 0.001);
    ball.kick(0);
    expect(ball.state).toBe("In flight");
    ball.recall();
    for (let i = 0; i < 90; i++) ball.step(p, 0);
    expect(ball.state).toBe("Ready");
    expect(ball.velocity.y).toBe(0);
    expect(ball.position.y).toBeCloseTo(radius);
  } finally {
    world.free();
  }
});
it("keeps the visible ball and instanced cord synchronized over running frames", () => {
  const ball = start(),
    view = createLeashView(ball);
  ball.kick(0);
  for (let i = 0; i < 600; i++) {
    ball.step({ x: i / 12, y: Math.max(0, Math.sin(i * 0.1)), z: 0 }, i / 80);
    view.draw();
    expect(ball.position.distanceTo(ball.anchor)).toBeLessThanOrEqual(reach + 1e-8);
    expect(view.group.children[0]?.position.equals(ball.position)).toBe(true);
  }
});

it("stays ahead of a sprint and clears the legs through a U-turn", () => {
  const ball = start();
  for (let i = 1; i <= 90; i++) {
    const player = { ...p, z: -i * 0.12 };
    ball.step(player, 0);
    expect(ball.position.z - player.z).toBeCloseTo(-0.74);
  }
  for (let i = 0; i < 90; i++) {
    ball.step({ ...p, z: -10.8 }, Math.PI);
    expect(Math.hypot(ball.position.x, ball.position.z + 10.8)).toBeGreaterThanOrEqual(0.41999);
  }
  expect(ball.position.z).toBeGreaterThan(-10.8);
});
it("reels in a distant ball before a queued kick, and cancels that kick on recall", () => {
  const ball = start();
  ball.position.z = -3;
  ball.kick(0);
  expect(ball.state).toBe("Recalling");
  expect(ball.velocity.z).toBe(0);
  ball.recall();
  for (let i = 0; i < 80; i++) {
    ball.step(p, 0);
    expect(ball.state).not.toBe("In flight");
  }
  ball.position.z = -3;
  ball.kick(0);
  for (let i = 0; i < 60 && ball.state !== "In flight"; i++) ball.step(p, 0);
  expect(ball.state).toBe("In flight");
  expect(ball.position.distanceTo(ball.anchor)).toBeLessThan(1.6);
});
it("sweeps the path for a lateral impact even when the grip has clear sight", () => {
  const ball = new Leash(
    () => 0,
    (origin, delta) =>
      origin.y < 0.3 && delta.x > 0.1
        ? { time_of_impact: 0.25, normal1: { x: -1, y: 0, z: 0 } }
        : null,
  );
  ball.reset(p, 0);
  ball.kick(-Math.PI / 2);
  ball.step(p, 0);
  expect(ball.velocity.x).toBeLessThan(0);
  expect(ball.position.x).toBeLessThan(0.53);
});
