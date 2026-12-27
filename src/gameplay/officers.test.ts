import { describe, expect, it } from "vitest";
import { createOfficerSquad, DEPLOY_RANGE_M, OFFICER_RUN_MPS } from "./officers";

const suspect = { x: 0, y: 0, z: 0 };
const stoppedUnit = { id: "police-1", position: { x: 30, y: 0, z: 0 }, speedMps: 0.2 };

function run(
  squad: ReturnType<typeof createOfficerSquad>,
  seconds: number,
  frame = { level: 2, suspect, units: [stoppedUnit] },
) {
  let closest = Infinity;
  for (let t = 0; t < seconds; t += 1 / 30) closest = squad.update(1 / 30, frame);
  return closest;
}

describe("officer squad", () => {
  it("deploys two officers from a stopped car and runs them to the suspect", () => {
    const squad = createOfficerSquad();
    expect(run(squad, 0.1)).toBeGreaterThan(25);
    expect(squad.count).toBe(2);
    const seconds = (30 - 1.1) / OFFICER_RUN_MPS + 1;
    expect(run(squad, seconds)).toBeLessThan(1.3);
    for (const { state } of squad.officers) expect(state.activity).not.toBe("run");
  });

  it("stays in the car while it is moving, too far away or there is no pursuit", () => {
    for (const frame of [
      { level: 2, suspect, units: [{ ...stoppedUnit, speedMps: 6 }] },
      {
        level: 2,
        suspect,
        units: [{ ...stoppedUnit, position: { x: DEPLOY_RANGE_M + 5, y: 0, z: 0 } }],
      },
      { level: 0, suspect, units: [stoppedUnit] },
    ]) {
      const squad = createOfficerSquad();
      run(squad, 1, frame);
      expect(squad.count).toBe(0);
    }
  });

  it("neither leaves the car for nor catches a suspect on the viaduct overhead", () => {
    const above = { x: 0, y: 14, z: 0 };
    const squad = createOfficerSquad();
    expect(run(squad, 2, { level: 2, suspect: above, units: [stoppedUnit] })).toBe(Infinity);
    expect(squad.count).toBe(0);
    // Already on foot when the suspect gets onto the deck: in range on the map, not in reach.
    run(squad, 7);
    expect(squad.count).toBe(2);
    expect(run(squad, 1, { level: 2, suspect: above, units: [stoppedUnit] })).toBe(Infinity);
  });

  it("sidesteps a building footprint between the car and the suspect", () => {
    // A wall block from x 10–20, z −6–6 stands on the direct line.
    const blocked = ({ x, z }: { x: number; z: number }) => x > 10 && x < 20 && Math.abs(z) < 6;
    const squad = createOfficerSquad({ blocked });
    const closest = run(squad, 14);
    expect(closest).toBeLessThan(1.5);
    for (const { state } of squad.officers) expect(blocked(state.position)).toBe(false);
  });

  it("follows a street route around a U-shaped block that traps wall-following", () => {
    // A block from x 8–22, z −20–20 with a courtyard open towards the patrol car.
    const blocked = ({ x, z }: { x: number; z: number }) =>
      x > 8 && x < 22 && Math.abs(z) < 20 && !(x > 12 && Math.abs(z) < 14);
    const street = [
      { x: 30, z: 0 },
      { x: 30, z: 26 },
      { x: 0, z: 26 },
      { x: 0, z: 0 },
    ];
    let requests = 0;
    const route = (from: { x: number; z: number }, to: { x: number; z: number }) => {
      requests += 1;
      return [from, ...street, to];
    };
    const squad = createOfficerSquad({ blocked, route });
    const closest = run(squad, 30);
    expect(closest).toBeLessThan(1.5);
    expect(requests).toBeGreaterThan(0);
    for (const { state } of squad.officers) expect(blocked(state.position)).toBe(false);
  });

  it("stands down when the wanted level clears and caps the squad size", () => {
    const squad = createOfficerSquad({ maxOfficers: 3 });
    run(squad, 0.2, {
      level: 3,
      suspect,
      units: [stoppedUnit, { ...stoppedUnit, id: "police-2", position: { x: -20, y: 0, z: 4 } }],
    });
    expect(squad.count).toBe(3);
    run(squad, 0.1, { level: 0, suspect, units: [] });
    expect(squad.count).toBe(0);
  });

  it("holds at car-door distance instead of running into a driven suspect's chassis", () => {
    const squad = createOfficerSquad();
    const frame = { level: 2, suspect, units: [stoppedUnit], standoffM: 2.6 };
    const closest = run(squad, 9, frame);
    expect(closest).toBeGreaterThan(2.45);
    expect(closest).toBeLessThan(2.9);
    for (const { state } of squad.officers) {
      expect(Math.hypot(state.position.x, state.position.z)).toBeGreaterThan(2.45);
    }
  });

  it("can be punched down, slides with the blow and then gets back up", () => {
    const squad = createOfficerSquad();
    run(squad, 1);
    const officer = [...squad.officers][0]!;
    const before = { ...officer.state.position };
    const punchAt = { x: before.x, y: before.y, z: before.z + 1.2 };
    const hit = squad.strike(punchAt, 0);
    expect(hit?.officerId).toBe(officer.state.id);
    expect(officer.state.activity).toBe("stumble");
    run(squad, 0.35);
    expect(officer.state.position.z).toBeLessThan(before.z - 0.2);
    run(squad, 2.4);
    expect(officer.state.activity).not.toBe("stumble");
  });

  it("redeploys a unit after its first officers give up beyond their chase range", () => {
    const squad = createOfficerSquad();
    run(squad, 0.2);
    expect(squad.count).toBe(2);
    run(squad, 0.2, { level: 2, suspect: { x: 140, y: 0, z: 0 }, units: [stoppedUnit] });
    expect(squad.count).toBe(0);
    run(squad, 0.2);
    expect(squad.count).toBe(2);
  });
});
