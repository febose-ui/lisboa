import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Uint8BufferAttribute,
  type Scene,
} from "three";
import type { VehicleType } from "../contracts";
import { createDistantPaint, type VehicleVisual } from "./visual";

/**
 * Bake the undeformed body and cheap round tyres once per traffic model.
 * One painted shell at distance, plus the car's own lamps when illuminated.
 * Retain the live rig for close approaches and theft.
 */
export function bakeTrafficBody(visual: VehicleVisual) {
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    uvs: number[] = [];
  const lenses = visual.lamps.map(() => [] as BufferGeometry[]);
  const wheels = new Set(visual.wheels.map((w) => w.pivot));
  function append(g: BufferGeometry, colour: Color) {
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      index = g.index,
      uv = g.getAttribute("uv");
    for (let i = 0; i < (index?.count ?? p.count); i++) {
      const v = index ? index.getX(i) : i;
      positions.push(p.getX(v), p.getY(v), p.getZ(v));
      normals.push(n.getX(v), n.getY(v), n.getZ(v));
      colors.push(colour.r, colour.g, colour.b);
      uvs.push(uv ? Math.round(uv.getX(v) * 255) : 0, uv ? Math.round(uv.getY(v) * 255) : 0);
    }
  }
  // Called at spawn before the first pose. All transforms are car-local.
  visual.group.updateMatrixWorld(true);
  for (const part of visual.group.children) {
    if (part instanceof Group && wheels.has(part)) continue;
    part.traverseVisible((mesh) => {
      if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return;
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const lens = lenses[visual.lamps.indexOf(mesh.material)];
      if (lens) {
        lens.push(geometry);
        return;
      }
      append(geometry, mesh.material.color);
      geometry.dispose();
    });
  }
  const rubber = new Color(0x1d1e20);
  for (const wheel of visual.wheels) {
    const { x, y, z } = wheel.pivot.position;
    const tyre = new CylinderGeometry(wheel.radius, wheel.radius, 0.22, 8)
      .rotateZ(Math.PI / 2)
      .translate(x, y, z);
    append(tyre, rubber);
    tyre.dispose();
  }
  const geometry = new BufferGeometry();
  geometry.addGroup(0, positions.length / 3, 0);
  for (const [index, parts] of lenses.entries()) {
    if (!parts.length) continue;
    const start = positions.length / 3;
    for (const part of parts) {
      append(part, visual.lamps[index]!.color);
      part.dispose();
    }
    geometry.addGroup(start, positions.length / 3 - start, index + 1);
  }
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new Uint8BufferAttribute(uvs, 2, true));
  geometry.computeBoundingSphere();
  return geometry;
}

export function createTrafficLod(scene: Scene) {
  const models = new Map<string, BufferGeometry>();
  const material = createDistantPaint();
  const low = new Map<VehicleVisual, { mesh: Mesh; lit: MeshStandardMaterial[] }>();
  return {
    add(type: VehicleType, visual: VehicleVisual) {
      // Police beacons, individual riders and cargo remain animated.
      if (type === "police" || type === "tuktuk" || type === "motorbike") return;
      // Share by the finite spawn palette and silhouette, never by vehicle ID.
      const key =
        type === "hatchback" ? [type, visual.sedan, visual.paintColour?.()].join("/") : type;
      let geometry = models.get(key);
      if (!geometry) {
        geometry = bakeTrafficBody(visual);
        models.set(key, geometry);
      }
      const mesh = new Mesh(geometry, material);
      mesh.name = "distant-" + type;
      mesh.visible = false;
      scene.add(mesh);
      low.set(visual, { mesh, lit: [material, ...visual.lamps] });
    },
    update(visual: VehicleVisual, distanceSquared: number, lamps: number, smoking = false) {
      const proxy = low.get(visual);
      if (!proxy) return;
      const { mesh, lit } = proxy;
      const illuminated = lamps >= 0.05;
      const range = (illuminated ? 74 : 56) - (mesh.visible ? 8 : 0);
      mesh.visible = distanceSquared > range ** 2 && !smoking && !visual.bulletDamage.broken;
      visual.group.visible = !mesh.visible;
      if (mesh.visible) {
        mesh.material = illuminated ? lit : material;
        mesh.position.copy(visual.group.position);
        mesh.quaternion.copy(visual.group.quaternion);
      }
    },
    remove(visual: VehicleVisual) {
      const proxy = low.get(visual);
      if (!proxy) return;
      scene.remove(proxy.mesh);
      visual.group.visible = true;
      low.delete(visual);
    },
    dispose() {
      for (const [visual, { mesh }] of low) {
        scene.remove(mesh);
        visual.group.visible = true;
      }
      low.clear();
      for (const geometry of models.values()) geometry.dispose();
      models.clear();
      material.dispose();
    },
  };
}
