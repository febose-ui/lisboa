import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { geoToLocal } from "../../geo";
import { CASTLE_CENTRE, JERONIMOS_CENTRE, PRACA_CENTRE } from "./footprint-models";
import { createKitMaterials } from "./kit";
import {
  CRISTO_REI,
  PADRAO,
  SANTA_JUSTA,
  buildCristoRei,
  buildPadrao,
  buildSantaJusta,
} from "./monuments";

/**
 * Reference positions read from the OpenStreetMap extract this branch was
 * generated from (Overpass, 2026-12-10, ODbL): footprint centroids of the
 * mapped objects. The Almada extract of 2026-12-12 supplies two opposite
 * corners of the Cristo Rei pedestal footprint (way/1107958191).
 */
const OSM = {
  padrao: geoToLocal(38.693652, -9.205718), // way/152327819
  santaJusta: geoToLocal(38.712117, -9.139405), // way/115238861
  castle: geoToLocal(38.713952, -9.13359), // way/1382432568 (castle grounds)
  jeronimosChurch: geoToLocal(38.697774, -9.20534), // relation/11318402
  jeronimosMonastery: geoToLocal(38.697736, -9.206625), // relation/11318401
  cristoRei: geoToLocal((38.6786829 + 38.6785301) / 2, (-9.1714315 - 9.1712344) / 2),
  // Arco da Rua Augusta and the Cais das Colunas frame the square north–south.
  pracaNorth: geoToLocal(38.70866, -9.13659),
  pracaSouth: geoToLocal(38.70642, -9.13646),
};

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

function bounds(group: THREE.Object3D) {
  group.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(group);
}

describe("Lisbon landmark placement against OpenStreetMap", () => {
  it("places each monument on its mapped footprint", () => {
    expect(distance(PADRAO, OSM.padrao)).toBeLessThan(15);
    expect(distance(SANTA_JUSTA, OSM.santaJusta)).toBeLessThan(5);
    expect(distance(CASTLE_CENTRE, OSM.castle)).toBeLessThan(60);
    expect(distance(CRISTO_REI, OSM.cristoRei)).toBeLessThan(5);
    const jeronimos = {
      x: (OSM.jeronimosChurch.x + OSM.jeronimosMonastery.x) / 2,
      z: (OSM.jeronimosChurch.z + OSM.jeronimosMonastery.z) / 2,
    };
    expect(distance(JERONIMOS_CENTRE, jeronimos)).toBeLessThan(80);
  });

  it("centres the Praça arcades between the arch and the river steps", () => {
    const mid = {
      x: (OSM.pracaNorth.x + OSM.pracaSouth.x) / 2,
      z: (OSM.pracaNorth.z + OSM.pracaSouth.z) / 2,
    };
    expect(distance(PRACA_CENTRE, mid)).toBeLessThan(40);
  });

  it("puts Cristo Rei across the river, south of the bridge's Almada end", () => {
    expect(CRISTO_REI.z).toBeGreaterThan(3150);
    expect(CRISTO_REI.x).toBeGreaterThan(-3300);
    expect(CRISTO_REI.x).toBeLessThan(-2700);
  });

  it("builds monuments at their real scale", () => {
    const materials = createKitMaterials();
    const cristo = buildCristoRei(materials, 92);
    // 82 m pedestal plus a 28 m statue on the Almada plateau.
    expect(bounds(cristo.group).max.y).toBeGreaterThan(92 + 100);
    expect(bounds(cristo.group).max.y).toBeLessThan(92 + 125);
    const padrao = buildPadrao(materials, 1.6);
    const padraoBox = bounds(padrao.group);
    expect(padraoBox.max.y - 1.6).toBeGreaterThan(45);
    expect(padraoBox.max.y - 1.6).toBeLessThan(60);
    const santaJusta = buildSantaJusta(materials, 20.8);
    const liftBox = bounds(santaJusta.group);
    expect(liftBox.max.y - 20.8).toBeGreaterThan(40);
    expect(liftBox.max.y - 20.8).toBeLessThan(52);
    for (const built of [cristo, padrao, santaJusta]) built.dispose();
  });

  it("points the Padrão prow at the river", () => {
    const padrao = buildPadrao(createKitMaterials(), 1.6);
    const box = bounds(padrao.group);
    // The Tagus lies south (+Z): the prow juts south of the anchor while the
    // compass-rose pavement spreads inland to the north, as on the real site.
    expect(box.max.z - PADRAO.z).toBeGreaterThan(20);
    expect(PADRAO.z - box.min.z).toBeGreaterThan(80);
    padrao.dispose();
  });
});
