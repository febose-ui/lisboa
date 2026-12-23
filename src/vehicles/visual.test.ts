import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { buildSculptedBody } from "./body";
import { clearVehicleModels, registerVehicleModel } from "./models";
import { vehicleSpec } from "./specs";
import type { VehicleDent } from "./vehicle";
import { createVehicleVisual, type VehicleVisual } from "./visual";

function snapshot(visual: VehicleVisual): number[][] {
  visual.group.updateMatrixWorld(true);
  const meshes: number[][] = [];
  visual.group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.getAttribute("position");
    if (!position) return;
    const values: number[] = [];
    for (let index = 0; index < position.count; index++)
      values.push(position.getX(index), position.getY(index), position.getZ(index));
    meshes.push(values);
  });
  return meshes;
}

function largestChange(before: number[][], after: number[][]): number {
  expect(after).toHaveLength(before.length);
  let worst = 0;
  for (let mesh = 0; mesh < before.length; mesh++) {
    const a = before[mesh]!;
    const b = after[mesh]!;
    expect(b).toHaveLength(a.length);
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i]! - b[i]!));
  }
  return worst;
}

function checkDamageCache(make: () => VehicleVisual, dispose: () => void = () => {}) {
  const visual = make();
  try {
    const intact = snapshot(visual);
    const dent: VehicleDent = { x: 0.35, y: 0.15, z: 0.7, nx: 1, nz: 0, depth: 0.25 };
    visual.setDamage([dent], 1);
    const base = snapshot(visual);
    expect(largestChange(intact, base)).toBeGreaterThan(0.01);

    // Height changes the dent falloff even when x, z and depth stay the same.
    visual.setDamage([{ ...dent, y: 0.75 }], 1);
    expect(largestChange(base, snapshot(visual))).toBeGreaterThan(0.005);

    // Direction changes which way the panel is pushed.
    visual.setDamage([dent], 1);
    const restored = snapshot(visual);
    expect(largestChange(base, restored)).toBeLessThan(1e-6);
    visual.setDamage([{ ...dent, nx: -1, nz: 0 }], 1);
    expect(largestChange(restored, snapshot(visual))).toBeGreaterThan(0.01);

    // Changing an earlier dent while the last one stays identical rebuilds too.
    const second: VehicleDent = { x: -0.35, y: 0.2, z: -0.7, nx: -1, nz: 0, depth: 0.2 };
    visual.setDamage([dent, second], 1);
    const pair = snapshot(visual);
    visual.setDamage([{ ...dent, depth: 0.4 }, second], 1);
    expect(largestChange(pair, snapshot(visual))).toBeGreaterThan(0.01);

    visual.setDamage([], 1);
    expect(largestChange(intact, snapshot(visual))).toBeLessThan(1e-6);
  } finally {
    visual.dispose();
    dispose();
  }
}

describe("vehicle damage cache", () => {
  it("rebuilds procedural bodies when any dent field or earlier dent changes", () => {
    checkDamageCache(() => createVehicleVisual("hatchback"));
  });

  it("rebuilds sculpted bodies when any dent field or earlier dent changes", () => {
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xcc4444 });
    bodyMaterial.name = "body";
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 3, 4, 3, 10), bodyMaterial);
    body.name = "hatchback";
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x222222 });
    wheelMaterial.name = "trim";
    const wheel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.6, 0.6), wheelMaterial);
    wheel.name = "wheel";
    const root = new THREE.Group();
    root.add(body, wheel);
    registerVehicleModel("hatchback", root);
    checkDamageCache(
      () => createVehicleVisual("hatchback"),
      () => clearVehicleModels(),
    );
  });
});

describe("vehicle body and visual details", () => {
  it("restores the baked glass tint after repair", () => {
    const spec = vehicleSpec("hatchback");
    const glass = new THREE.Color(spec.glassColor).lerp(new THREE.Color(0x7798ac), 0.46);
    const visual = createVehicleVisual("hatchback");
    try {
      let glassMaterial: THREE.MeshStandardMaterial | undefined;
      visual.group.traverse((object) => {
        if (glassMaterial || !(object instanceof THREE.Mesh)) return;
        const material = object.material;
        if (
          material instanceof THREE.MeshStandardMaterial &&
          material.color.getHex() === glass.getHex()
        )
          glassMaterial = material;
      });
      expect(glassMaterial).toBeDefined();
      visual.setDamage([], 0);
      expect(glassMaterial!.color.getHex()).toBe(0x111111);
      visual.setDamage([], 1);
      expect(glassMaterial!.color.getHex()).toBe(glass.getHex());
    } finally {
      visual.dispose();
    }
  });

  it("casts and receives shadows on procedural wheels when requested", () => {
    const visual = createVehicleVisual("hatchback", { castShadow: true, receiveShadow: true });
    try {
      expect(visual.wheels.length).toBeGreaterThan(0);
      for (const wheel of visual.wheels) {
        let meshes = 0;
        wheel.pivot.traverse((object) => {
          if (!(object instanceof THREE.Mesh)) return;
          meshes += 1;
          expect(object.castShadow).toBe(true);
          expect(object.receiveShadow).toBe(true);
        });
        expect(meshes).toBeGreaterThan(0);
      }
    } finally {
      visual.dispose();
    }
  });

  it("disposes every paint material including ones no mesh uses", () => {
    const spy = vi.spyOn(THREE.Material.prototype, "dispose");
    const visual = createVehicleVisual("motorbike");
    try {
      visual.dispose();
      expect(spy.mock.calls.length).toBe(10);
    } finally {
      spy.mockRestore();
    }
  });

  it("cuts a wheel arch for every axle on a three-axle bus", () => {
    const material = () => new THREE.MeshStandardMaterial();
    const paint = {
      body: material(),
      roof: material(),
      trim: material(),
      glass: material(),
      accent: material(),
      headlight: material(),
      taillight: material(),
      chrome: material(),
    };
    const body = buildSculptedBody(vehicleSpec("bus"), "bus", paint);
    let bodyMesh: THREE.Mesh | undefined;
    body.group.traverse((object) => {
      if (bodyMesh || !(object instanceof THREE.Mesh)) return;
      if (object.material === paint.body) bodyMesh = object;
    });
    expect(bodyMesh).toBeDefined();
    const position = bodyMesh!.geometry.getAttribute("position");
    let arch = false;
    for (let index = 0; index < position.count; index += 1) {
      if (
        Math.abs(position.getZ(index) - 2.4) < 0.12 &&
        Math.abs(position.getY(index) + 0.04) < 0.12
      ) {
        arch = true;
        break;
      }
    }
    expect(arch).toBe(true);
  });
});
