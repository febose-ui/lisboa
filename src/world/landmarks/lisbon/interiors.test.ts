import { describe, expect, it } from "vitest";
import { Scene } from "three";
import { createLandmarkVisit } from "../../../game/landmark-visit";
import {
  INTERIOR_FADE_SECONDS,
  INTERIOR_POCKET_HEIGHT,
  LIFT_DOWN_SECONDS,
  LIFT_UP_SECONDS,
  createInteriorState,
  insideBounds,
  insideExitTrigger,
  insideSpawn,
  interiorPocket,
  liftCabinPosition,
  type InteriorAnchor,
} from "./interiors";

const jeronimos: InteriorAnchor = {
  id: "jeronimos",
  name: "Mosteiro dos Jerónimos",
  entrance: { x: 100, y: 8, z: 50 },
  entranceHeading: 0,
  exit: { x: 100, y: 8, z: 50 },
  exitHeading: Math.PI,
  groundY: 8,
};

const castelo: InteriorAnchor = {
  id: "castelo",
  name: "Castelo de São Jorge",
  entrance: { x: 200, y: 90, z: -100 },
  entranceHeading: 1,
  exit: { x: 200, y: 90, z: -100 },
  exitHeading: 1 + Math.PI,
  groundY: 90,
};

const santaJusta: InteriorAnchor = {
  id: "santa-justa",
  name: "Elevador de Santa Justa",
  entrance: { x: 300, y: 20, z: 10 },
  entranceHeading: Math.PI / 2,
  exit: { x: 300, y: 20, z: 10 },
  exitHeading: Math.PI / 2 + Math.PI,
  groundY: 20,
  lift: {
    x: 310,
    z: 10,
    baseY: 20.4,
    topY: 52.15,
    topStand: { x: 302, y: 52.15, z: 10 },
    topHeading: Math.PI,
    cabinHeading: Math.PI,
    walkway: { minX: 279.4, maxX: 305.4, minZ: 8.4, maxZ: 11.6 },
  },
};

const anchors = [jeronimos, castelo, santaJusta];

it("pins the current lift from the first F press even if cancelled mid-fade", () => {
  const riding: boolean[] = [];
  const visit = createLandmarkVisit(
    new Scene(),
    { interiorAnchors: () => anchors, setLiftRide: (value) => riding.push(value) },
    undefined,
    () => {},
  );
  expect(visit.interact(santaJusta.entrance, 0)).toBe(true);
  expect(riding).toEqual([true]);
  expect(visit.exit).toEqual(santaJusta.exit);
  visit.leave();
  expect(visit.state.active).toBe(false);
  expect(riding).toEqual([true, false]);
});

describe("interior placement", () => {
  it("puts the Jerónimos pocket above its portal and spawns inside the room", () => {
    expect(interiorPocket(jeronimos)).toEqual({ x: 100, y: 8 + INTERIOR_POCKET_HEIGHT, z: 50 });
    expect(insideSpawn(jeronimos)).toEqual({
      position: { x: 100, y: 168, z: 56.5 },
      heading: 0,
    });
    expect(insideExitTrigger(jeronimos)).toEqual({ x: 100, y: 168, z: 58.2 });
    expect(insideBounds(jeronimos)).toEqual({ minX: 85, maxX: 115, minZ: 41, maxZ: 59 });
  });

  it("places the castle room above the keep and spawns facing the window", () => {
    expect(interiorPocket(castelo)).toEqual({ x: 200, y: 250, z: -100 });
    expect(insideSpawn(castelo)).toEqual({
      position: { x: 200, y: 250, z: -104.2 },
      heading: Math.PI,
    });
    expect(insideExitTrigger(castelo)).toEqual({ x: 200, y: 250, z: -106 });
    expect(insideBounds(castelo)).toEqual({ minX: 193.5, maxX: 206.5, minZ: -106.5, maxZ: -93.5 });
  });

  it("eases the lift cabin between the base and the upper walkway", () => {
    const lift = santaJusta.lift!;
    expect(liftCabinPosition(lift, 0)).toEqual({ x: 310, y: 20.4, z: 10 });
    expect(liftCabinPosition(lift, 1)).toEqual({ x: 310, y: 52.15, z: 10 });
    const middle = liftCabinPosition(lift, 0.5);
    expect(middle.y).toBeCloseTo((20.4 + 52.15) / 2, 5);
  });
});

describe("interior state machine", () => {
  it("offers enter and lift prompts only near the street entrances", () => {
    const machine = createInteriorState(() => anchors);
    expect(machine.nearby(jeronimos.entrance)).toEqual({
      action: "enter",
      id: "jeronimos",
      key: "F",
      text: "enter Mosteiro dos Jerónimos",
    });
    expect(machine.nearby(castelo.entrance)).toMatchObject({ action: "enter", id: "castelo" });
    expect(machine.nearby(santaJusta.entrance)).toEqual({
      action: "ride-up",
      id: "santa-justa",
      key: "F",
      text: "ride Elevador de Santa Justa",
    });
    expect(machine.nearby({ x: 110, y: 8, z: 50 })).toBeUndefined();
    expect(machine.nearby({ x: 100, y: 20, z: 50 })).toBeUndefined();
  });

  it("enters Jerónimos, walks inside and leaves back to the street", () => {
    const machine = createInteriorState(() => anchors);
    expect(machine.interact(jeronimos.entrance, 0)).toBe(true);
    expect(machine.state).toBe("entering");
    expect(machine.busy).toBe(true);
    expect(machine.active).toBe(true);
    expect(machine.update(0.1, jeronimos.entrance)).toEqual([]);
    const events = machine.update(INTERIOR_FADE_SECONDS, jeronimos.entrance);
    expect(events.map((event) => event.type)).toEqual(["enter", "teleport"]);
    const spawn = insideSpawn(jeronimos);
    expect(events[1]).toMatchObject({ position: spawn.position, heading: spawn.heading });
    expect(machine.state).toBe("inside");
    expect(machine.busy).toBe(false);
    expect(machine.groundHeight(100, 50)).toBe(168);
    expect(machine.nearby(spawn.position)).toBeUndefined();
    const trigger = insideExitTrigger(jeronimos);
    expect(machine.nearby(trigger)).toEqual({
      action: "exit",
      id: "jeronimos",
      key: "F",
      text: "leave Mosteiro dos Jerónimos",
    });
    expect(machine.interact(trigger, 0)).toBe(true);
    expect(machine.state).toBe("exiting");
    const exitEvents = machine.update(INTERIOR_FADE_SECONDS, trigger);
    expect(exitEvents.map((event) => event.type)).toEqual(["teleport", "exit"]);
    expect(exitEvents[0]).toMatchObject({
      position: jeronimos.exit,
      heading: jeronimos.exitHeading,
    });
    expect(machine.state).toBe("outside");
    expect(machine.active).toBe(false);
    expect(machine.groundHeight(100, 50)).toBeUndefined();
    expect(machine.nearby(jeronimos.entrance)).toMatchObject({ action: "enter" });
  });

  it("recovers a player who falls out of the room instead of leaving them stuck", () => {
    const machine = createInteriorState(() => anchors);
    machine.enter("jeronimos");
    machine.update(INTERIOR_FADE_SECONDS, jeronimos.entrance);
    const spawn = insideSpawn(jeronimos);
    const fallen = machine.update(0.016, { x: 100, y: 100, z: 50 });
    expect(fallen).toEqual([
      { type: "teleport", position: spawn.position, heading: spawn.heading },
    ]);
    expect(machine.state).toBe("inside");
    const outside = machine.update(0.016, { x: 200, y: 168, z: 50 });
    expect(outside).toEqual([
      { type: "teleport", position: spawn.position, heading: spawn.heading },
    ]);
  });

  it("leaves immediately from inside and from a transition", () => {
    const machine = createInteriorState(() => anchors);
    expect(machine.leave()).toEqual([]);
    machine.enter("castelo");
    const events = machine.leave();
    expect(events.map((event) => event.type)).toEqual(["teleport", "exit"]);
    expect(events[0]).toMatchObject({ position: castelo.exit, heading: castelo.exitHeading });
    expect(machine.state).toBe("outside");
    expect(machine.active).toBe(false);
  });

  it("exits cleanly when the landmark anchor disappears", () => {
    let current = [jeronimos];
    const machine = createInteriorState(() => current);
    machine.enter("jeronimos");
    machine.update(INTERIOR_FADE_SECONDS, jeronimos.entrance);
    current = [];
    const events = machine.update(0.016, insideSpawn(jeronimos).position);
    expect(events.map((event) => event.type)).toEqual(["teleport", "exit"]);
    expect(machine.state).toBe("outside");
  });

  it("rides Santa Justa up to the walkway and back down", () => {
    const machine = createInteriorState(() => anchors);
    const lift = santaJusta.lift!;
    expect(machine.interact(santaJusta.entrance, 0)).toBe(true);
    expect(machine.state).toBe("entering");
    const start = machine.update(INTERIOR_FADE_SECONDS, santaJusta.entrance);
    expect(start.map((event) => event.type)).toEqual(["enter-lift", "place"]);
    expect(start[1]).toMatchObject({
      position: { x: 310, y: 20.4, z: 10 },
      heading: lift.cabinHeading,
    });
    expect(machine.state).toBe("lift-riding");
    expect(machine.busy).toBe(true);
    expect(machine.groundHeight(310, 10)).toBe(20.4);

    let lastY = 20.4;
    let topEvents: ReturnType<typeof machine.update> = [];
    const steps = Math.ceil(LIFT_UP_SECONDS / 0.5) + 2;
    const stateOf = (): string => machine.state;
    for (let i = 0; i < steps && stateOf() === "lift-riding"; i++) {
      const events = machine.update(0.5, { x: 310, y: lastY, z: 10 });
      const place = events.find((event) => event.type === "place");
      if (place?.position) {
        expect(place.position.y).toBeGreaterThanOrEqual(lastY);
        lastY = place.position.y;
      }
      if (stateOf() === "lift-top") topEvents = events;
    }
    expect(machine.state).toBe("lift-top");
    expect(topEvents.map((event) => event.type)).toEqual(["place", "teleport", "lift-top"]);
    expect(topEvents[1]).toMatchObject({
      position: lift.topStand,
      heading: lift.topHeading,
    });
    expect(machine.busy).toBe(false);
    expect(machine.active).toBe(true);
    expect(machine.groundHeight(302, 10)).toBe(lift.topY);
    expect(machine.nearby(lift.topStand)).toEqual({
      action: "ride-down",
      id: "santa-justa",
      key: "F",
      text: "ride down · Elevador de Santa Justa",
    });

    expect(machine.interact(lift.topStand, lift.topHeading)).toBe(true);
    expect(machine.state).toBe("lift-returning");
    expect(machine.busy).toBe(true);
    let downY = lift.topY;
    let endEvents: ReturnType<typeof machine.update> = [];
    const downSteps = Math.ceil(LIFT_DOWN_SECONDS / 0.5) + 2;
    for (let i = 0; i < downSteps && stateOf() === "lift-returning"; i++) {
      const events = machine.update(0.5, { x: 310, y: downY, z: 10 });
      const place = events.find((event) => event.type === "place");
      if (place?.position) {
        expect(place.position.y).toBeLessThanOrEqual(downY);
        downY = place.position.y;
      }
      if (stateOf() === "outside") endEvents = events;
    }
    expect(machine.state).toBe("outside");
    expect(endEvents.map((event) => event.type)).toEqual(["place", "teleport", "exit-lift"]);
    expect(endEvents[1]).toMatchObject({
      position: santaJusta.exit,
      heading: santaJusta.exitHeading,
    });
    expect(machine.active).toBe(false);
    expect(machine.groundHeight(310, 10)).toBeUndefined();
  });

  it("recovers a player who falls off the walkway and leaves the lift cleanly", () => {
    const machine = createInteriorState(() => anchors);
    const lift = santaJusta.lift!;
    machine.enter("santa-justa");
    machine.update(INTERIOR_FADE_SECONDS, santaJusta.entrance);
    for (let i = 0; i < 20 && machine.state === "lift-riding"; i++)
      machine.update(0.5, { x: 310, y: 40, z: 10 });
    expect(machine.state).toBe("lift-top");
    const recovered = machine.update(0.016, { x: 310, y: 10, z: 10 });
    expect(recovered).toEqual([
      { type: "teleport", position: lift.topStand, heading: lift.topHeading },
    ]);
    const left = machine.leave();
    expect(left.map((event) => event.type)).toEqual(["teleport", "exit-lift"]);
    expect(machine.state).toBe("outside");
  });

  it("reports a stable snapshot and resets", () => {
    const machine = createInteriorState(() => anchors);
    expect(machine.snapshot).toMatchObject({
      state: "outside",
      id: null,
      busy: false,
      active: false,
      floorY: null,
    });
    machine.enter("castelo");
    expect(machine.snapshot).toMatchObject({ state: "entering", id: "castelo", busy: true });
    machine.update(INTERIOR_FADE_SECONDS, castelo.entrance);
    expect(machine.snapshot).toMatchObject({
      state: "inside",
      id: "castelo",
      busy: false,
      active: true,
      floorY: 250,
    });
    machine.reset();
    expect(machine.snapshot).toMatchObject({ state: "outside", id: null, active: false });
  });
});

describe("santa-justa without a lift anchor", () => {
  it("never offers or starts the lift when the anchor has no lift", () => {
    const broken: InteriorAnchor = { ...santaJusta, lift: undefined };
    const machine = createInteriorState(() => [broken]);
    expect(machine.nearby(santaJusta.entrance)).toBeUndefined();
    expect(machine.interact(santaJusta.entrance, 0)).toBe(false);
    expect(machine.enter("santa-justa")).toBe(false);
    expect(machine.state).toBe("outside");
    expect(machine.busy).toBe(false);
  });

  it("returns to outside if the lift disappears during the fade", () => {
    const anchor: { -readonly [K in keyof InteriorAnchor]: InteriorAnchor[K] } = { ...santaJusta };
    const machine = createInteriorState(() => [anchor]);
    expect(machine.interact(santaJusta.entrance, 0)).toBe(true);
    expect(machine.state).toBe("entering");
    anchor.lift = undefined;
    const events = machine.update(INTERIOR_FADE_SECONDS, santaJusta.entrance);
    expect(events).toEqual([]);
    expect(machine.state).toBe("outside");
    expect(machine.busy).toBe(false);
  });
});
