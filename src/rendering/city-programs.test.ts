import { InstancedMesh, Mesh, Scene } from "three";
import { expect, it } from "vitest";
import { createSignalTile } from "../stubs/lisbon-signals";
import { createUmbrellas } from "../stubs/lisbon-umbrellas";
import { createWipers } from "../vehicles/wipers";
import { prepareCityPrograms } from "./city-programs";
import { createStreetClusters } from "./street-clusters";

it("prepares the colour attribute before dry weather and dark signals turn active", () => {
  const signals = createSignalTile([{ x: 0, z: 0 }], {
    getHeightAt: () => 1,
    raycastGround: () => undefined,
  })!;
  const bulbs = signals.group.children[1] as InstancedMesh;
  const canopies = createUmbrellas(2).object;
  const blades = createWipers().object;
  for (const batch of [bulbs, canopies, blades]) {
    expect(batch.count).toBe(0);
    expect(batch.instanceColor).not.toBeNull();
  }
  const attribute = bulbs.instanceColor;
  signals.update(() => ({ aspect: "green", yaw: 0 }));
  expect(bulbs.instanceColor).toBe(attribute);
  signals.dispose();
  for (const batch of [canopies, blades]) {
    batch.dispose();
    batch.geometry.dispose();
    batch.material.dispose();
  }
});

it("prepares hidden shader variants and releases their temporary materials after compilation", () => {
  const scene = new Scene();
  const clusters = createStreetClusters();
  const release = prepareCityPrograms(scene, clusters);
  const pending = new Set();
  const keys: string[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const { material } = object;
    pending.add(material);
    keys.push(material.customProgramCacheKey());
    material.addEventListener("dispose", () => pending.delete(material));
  });
  scene.traverseVisible((object) => expect(object).not.toBeInstanceOf(Mesh));
  expect(keys).toContain("lisboa-flood-v3-paint");
  expect(keys.some((key) => key.endsWith(":street-clusters-v1"))).toBe(true);
  release();
  expect(scene.children).toHaveLength(0);
  expect(pending.size).toBe(0);
  clusters.dispose();
});
