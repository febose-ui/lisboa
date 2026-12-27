import {
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  Scene,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import { ownerOf, ResourceLedger } from "./resource-ledger";

const renderer = () =>
  ({
    info: { programs: [{ name: "road" }, { name: "road" }, { name: "" }] },
    properties: { get: () => ({}) },
  }) as unknown as WebGLRenderer;

function prop(name: string) {
  const texture = new DataTexture(new Uint8Array(4), 1, 1);
  texture.name = name + "-map";
  const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: texture }));
  mesh.name = name;
  return mesh;
}

describe("ResourceLedger", () => {
  it("groups streamed copies under one owner", () => {
    const scene = new Scene();
    const tile = new Group();
    const names = ["terrain:-1,0:lod0", "terrain:12,-7:lod0"].map((name) => {
      const mesh = prop(name);
      tile.add(mesh);
      return mesh;
    });
    scene.add(tile);
    expect(ownerOf(names[0]!)).toBe("terrain:#:lod#");
    expect(ownerOf(names[1]!)).toBe(ownerOf(names[0]!));
  });

  it("tells a removed but undisposed upload from one in use", () => {
    const scene = new Scene();
    const ledger = new ResourceLedger(renderer());
    const kept = prop("kept");
    const lost = prop("lost");
    scene.add(kept, lost);
    for (const mesh of [kept, lost]) ledger.drawn(mesh.geometry, mesh.material, mesh, scene);
    scene.remove(lost);
    const census = ledger.census()!;
    expect(census.geometries).toEqual({
      kept: { held: 1, detached: 0 },
      lost: { held: 0, detached: 1 },
    });
    expect(census.textures["lost-map"]).toEqual({ held: 0, detached: 1 });
    expect(census).toMatchObject({ detachedGeometries: 1, detachedTextures: 1 });
    expect(census.programs).toEqual({ road: 2, unnamed: 1 });
  });

  it("names the first object drawn with a program", () => {
    const linked = {
      info: { programs: [] },
      properties: { get: () => ({ currentProgram: { id: 7 } }) },
    } as unknown as WebGLRenderer;
    const scene = new Scene();
    const ledger = new ResourceLedger(linked);
    const cars = [prop("van"), prop("bus")];
    scene.add(...cars);
    for (const mesh of cars) ledger.drawn(mesh.geometry, mesh.material, mesh, scene, "shadow ");
    expect(ledger.programOwner(7)).toBe("shadow van");
    expect(ledger.programOwner(8)).toBeUndefined();
  });

  it("includes the last submitted frame in a peak and clears it on reset", () => {
    const ledger = new ResourceLedger(renderer());
    const mesh = prop("cab");
    const scene = new Scene();
    scene.add(mesh);
    ledger.drawn(mesh.geometry, mesh.material, mesh, scene);
    ledger.beginFrame();
    ledger.drawn(mesh.geometry, mesh.material, mesh, scene);
    ledger.drawn(mesh.geometry, mesh.material, mesh, scene, "shadow ");
    expect(ledger.peakDraws).toEqual({ draws: 2, owners: { cab: 1, "shadow cab": 1 } });
    ledger.resetPeak();
    expect(ledger.peakDraws).toEqual({ draws: 0, owners: {} });
  });

  it("forgets a disposed resource and counts it again after another upload", () => {
    const scene = new Scene();
    const ledger = new ResourceLedger(renderer());
    const mesh = prop("car");
    scene.add(mesh);
    ledger.drawn(mesh.geometry, mesh.material, mesh, scene);
    mesh.geometry.dispose();
    mesh.material.map!.dispose();
    expect(ledger.census()).toMatchObject({ geometries: {}, textures: {} });
    ledger.drawn(mesh.geometry, mesh.material, mesh, scene);
    expect(ledger.census()!.geometries).toEqual({ car: { held: 1, detached: 0 } });
    expect(ledger.census()!.textures).toEqual({ "car-map": { held: 1, detached: 0 } });
  });
});
