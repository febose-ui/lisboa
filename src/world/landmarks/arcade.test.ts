import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildArcadeRow, buildPracaArcades, disposePracaArcades } from "./arcade";
import { PRACA_PLAZA } from "./fixtures";
import { disposeObject3D } from "./stone";

function firstHit(row: THREE.Object3D, x: number, z: number): number {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(x, 2, z),
    new THREE.Vector3(0, 0, -1),
    0.01,
    80,
  );
  return ray.intersectObject(row, true)[0]?.distance ?? Number.POSITIVE_INFINITY;
}

describe("Pombaline arcade rows", () => {
  it("builds evenly spaced bays with open arches", () => {
    const length = 46;
    const built = buildArcadeRow({ length });
    expect(built.length).toBe(length);
    expect(built.bays).toBe(10);
    expect(built.stats.drawCalls).toBe(1);
    expect(built.stats.triangles).toBeGreaterThan(2000);
    built.group.updateMatrixWorld(true);
    const bayWidth = length / built.bays;
    const bayCentre = -length / 2 + bayWidth / 2;
    const pierCentre = -length / 2 + bayWidth;
    // Bay centre sees through the arcade to the rear wall; the pier stops the ray.
    expect(firstHit(built.group, bayCentre, 5)).toBeGreaterThan(12);
    expect(firstHit(built.group, pierCentre, 5)).toBeLessThan(5.5);
    disposeObject3D(built.group);
  });
});

describe("Praça do Comércio arcades", () => {
  it("wraps three sides and leaves the Rua Augusta gap open", () => {
    const built = buildPracaArcades({
      centre: PRACA_PLAZA.centre,
      width: PRACA_PLAZA.width,
      depth: PRACA_PLAZA.depth,
      groundY: 4.2,
      archGap: 34,
    });
    expect(built.rows).toHaveLength(4);
    expect(built.stats.drawCalls).toBe(4);
    expect(built.stats.triangles).toBeGreaterThan(20_000);
    for (const row of built.rows) expect(row.group.position.y).toBe(4.2);
    const north = built.rows.slice(2);
    for (const row of north) {
      expect(Math.abs(row.group.position.x - PRACA_PLAZA.centre.x)).toBeGreaterThan(16);
      expect(row.group.position.z).toBeCloseTo(PRACA_PLAZA.centre.z - PRACA_PLAZA.depth / 2, 6);
    }
    disposePracaArcades(built);
  });

  it("keeps wide reduced-detail arches below the upper windows", () => {
    const row = buildArcadeRow({ length: 45, bays: 5, height: 16.6, detail: "reduced" });
    row.group.updateMatrixWorld(true);
    const bayCentre = -22.5 + 4.5;
    const ray = new THREE.Raycaster(
      new THREE.Vector3(bayCentre, 7.5, 2),
      new THREE.Vector3(0, 0, -1),
      0.01,
      10,
    );
    expect(ray.intersectObject(row.group, true)[0]?.distance).toBeGreaterThan(1.9);
    disposeObject3D(row.group);
  });

  it("honours a reduced detail level", () => {
    const full = buildPracaArcades({
      centre: PRACA_PLAZA.centre,
      width: PRACA_PLAZA.width,
      depth: PRACA_PLAZA.depth,
      detail: "full",
    });
    const reduced = buildPracaArcades({
      centre: PRACA_PLAZA.centre,
      width: PRACA_PLAZA.width,
      depth: PRACA_PLAZA.depth,
      detail: "reduced",
    });
    expect(reduced.stats.triangles).toBeLessThan(full.stats.triangles);
    disposePracaArcades(full);
    disposePracaArcades(reduced);
  });
});
