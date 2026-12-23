import { describe, expect, it } from "vitest";
import { cityZone, isStoneWall, standsAboveGround, swapped, wallHeight } from "./looks";

describe("building looks coverage", () => {
  it("recognises bare stone walls", () => {
    expect(isStoneWall({ barrier: "city_wall" })).toBe(true);
    expect(isStoneWall({ barrier: "retaining_wall" })).toBe(true);
    expect(isStoneWall({ barrier: "fence" })).toBe(false);
    expect(isStoneWall({ wall: "castle_wall" })).toBe(true);
    expect(isStoneWall({ historic: "aqueduct" })).toBe(true);
    expect(isStoneWall({ amenity: "fountain" })).toBe(true);
    expect(isStoneWall({ building: "yes" })).toBe(false);
  });

  it("derives free-standing wall heights in priority order", () => {
    expect(wallHeight({ height: "12" })).toBe(12);
    expect(wallHeight({ height: "45" })).toBe(30);
    expect(wallHeight({ height: "0" })).toBe(2.6);
    expect(wallHeight({ barrier: "city_wall" })).toBe(7);
    expect(wallHeight({ wall: "castle_wall" })).toBe(7);
    expect(wallHeight({ historic: "aqueduct" })).toBe(5);
    expect(wallHeight({ amenity: "fountain" })).toBe(3.6);
    expect(wallHeight({ barrier: "retaining_wall" })).toBe(1.6);
    expect(wallHeight({ barrier: "fence" })).toBe(1.8);
    expect(wallHeight({ barrier: "hedge" })).toBe(1.8);
    expect(wallHeight({})).toBe(2.6);
    expect(wallHeight({ height: "2", barrier: "city_wall" })).toBe(2);
  });

  it("knows which mapped structures sit on the ground", () => {
    expect(standsAboveGround({ barrier: "kerb" })).toBe(false);
    expect(standsAboveGround({ location: "underground" })).toBe(false);
    expect(standsAboveGround({ building: "yes" })).toBe(true);
  });

  it("classifies city zones by the ring bands", () => {
    expect(cityZone({ x: -100, z: -300 })).toBe("baixa");
    expect(cityZone({ x: 300, z: -300 })).toBe("old");
    expect(cityZone({ x: 250, z: -650 })).toBe("old");
    expect(cityZone({ x: -400, z: -900 })).toBe("chiado");
    expect(cityZone({ x: -1500, z: -500 })).toBe("old");
    expect(cityZone({ x: -6000, z: 1000 })).toBe("old");
    expect(cityZone({ x: -2000, z: -2000 })).toBe("avenue");
    expect(cityZone({ x: 8000, z: 8000 })).toBe("outer");
  });

  it("detects storeys and height entered the wrong way round", () => {
    expect(swapped(15, 5)).toBe(true);
    expect(swapped(15, 23)).toBe(false);
    expect(swapped(15, 5.5)).toBe(false);
    expect(swapped(5, 3)).toBe(false);
    expect(swapped(7, 1)).toBe(false);
    expect(swapped(7, 9)).toBe(true);
    expect(swapped(7, 9.5)).toBe(false);
  });
});
