import { describe, expect, it } from "vitest";
import { Mesh } from "three";
import {
  buildCastleInterior,
  buildJeronimosInterior,
  buildLiftCabin,
  buildLiftWalkway,
} from "./interior-scenes";
import { interiorPocket, type InteriorAnchor } from "./interiors";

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

const lift = {
  x: 310,
  z: 10,
  baseY: 20.4,
  topY: 52.15,
  topStand: { x: 302, y: 52.15, z: 10 },
  topHeading: Math.PI,
  cabinHeading: Math.PI,
  walkway: { minX: 279.4, maxX: 305.4, minZ: 8.4, maxZ: 11.6 },
};

describe("interior scenes", () => {
  it("builds the Jerónimos nave with a floor deck at the pocket and stained glass", () => {
    const pocket = interiorPocket(jeronimos);
    const built = buildJeronimosInterior(jeronimos);
    expect(built.group.name).toBe("interior:jeronimos");
    expect(built.group.position.toArray()).toEqual([pocket.x, pocket.y, pocket.z]);
    expect(built.group.children).toHaveLength(2);
    const light = built.group.children[1];
    expect(light).toBeInstanceOf(Mesh);
    expect((light as Mesh).material).toMatchObject({ transparent: true });
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(0);
    expect(built.deck.getAttribute("position").count).toBeGreaterThan(0);
    built.deck.computeBoundingBox();
    const deck = built.deck.boundingBox!;
    expect(deck.min.y).toBeCloseTo(pocket.y - 0.2, 5);
    expect(deck.max.y).toBeCloseTo(pocket.y + 0.3, 5);
    built.walls.computeBoundingBox();
    const walls = built.walls.boundingBox!;
    expect(walls.min.x).toBeLessThan(pocket.x - 15);
    expect(walls.max.x).toBeGreaterThan(pocket.x + 15);
    expect(walls.min.z).toBeLessThan(pocket.z - 9);
    expect(walls.max.z).toBeGreaterThan(pocket.z + 9);
    expect(() => built.dispose()).not.toThrow();
  });

  it("builds the castle keep room with a floor deck at the pocket", () => {
    const pocket = interiorPocket(castelo);
    const built = buildCastleInterior(castelo);
    expect(built.group.name).toBe("interior:castelo");
    expect(built.group.position.toArray()).toEqual([pocket.x, pocket.y, pocket.z]);
    expect(built.group.children).toHaveLength(2);
    const glow = built.group.children[1];
    expect(glow).toBeInstanceOf(Mesh);
    expect((glow as Mesh).material).toMatchObject({ transparent: true, blending: 2 });
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(0);
    expect(built.deck.getAttribute("position").count).toBeGreaterThan(0);
    built.deck.computeBoundingBox();
    const deck = built.deck.boundingBox!;
    expect(deck.min.y).toBeCloseTo(pocket.y - 0.2, 5);
    expect(deck.max.y).toBeCloseTo(pocket.y, 5);
    built.walls.computeBoundingBox();
    const walls = built.walls.boundingBox!;
    expect(walls.min.x).toBeLessThan(pocket.x - 6.5);
    expect(walls.max.x).toBeGreaterThan(pocket.x + 6.5);
    expect(() => built.dispose()).not.toThrow();
  });

  it("builds the lift cabin and the upper walkway collision", () => {
    const cabin = buildLiftCabin();
    expect(cabin.group.name).toBe("santa-justa:ride-cabin");
    expect(cabin.group.children).toHaveLength(1);
    expect(() => cabin.dispose()).not.toThrow();

    const walkway = buildLiftWalkway(lift);
    walkway.deck.computeBoundingBox();
    expect(walkway.deck.boundingBox!.max.y).toBeCloseTo(lift.topY, 5);
    expect(walkway.deck.boundingBox!.min.x).toBeCloseTo(lift.walkway.minX, 4);
    expect(walkway.deck.boundingBox!.max.x).toBeCloseTo(lift.walkway.maxX, 4);
    walkway.walls.computeBoundingBox();
    expect(walkway.walls.boundingBox!.min.y).toBeCloseTo(lift.topY, 5);
    expect(walkway.walls.boundingBox!.max.y).toBeCloseTo(lift.topY + 1.1, 5);
    expect(() => walkway.dispose()).not.toThrow();
  });
});
