import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type Scene,
} from "three";
import type { VehicleType } from "../contracts";
import type { VehicleVisual } from "./visual";

/**
 * Bake the undeformed body and cheap round tyres once per traffic model.
 * One diffuse draw replaces the paint, glass, wheel rims and spokes beyond
 * street-detail range. Retain the live rig for close approaches and theft.
 */
export function bakeTrafficBody(visual: VehicleVisual) {
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [];
  const wheels = new Set(visual.wheels.map((w) => w.pivot));
  function append(g: BufferGeometry, colour: Color) {
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      index = g.index;
    for (let i = 0; i < (index?.count ?? p.count); i++) {
      const v = index ? index.getX(i) : i;
      positions.push(p.getX(v), p.getY(v), p.getZ(v));
      normals.push(n.getX(v), n.getY(v), n.getZ(v));
      colors.push(colour.r, colour.g, colour.b);
    }
  }
  // Called at spawn before the first pose. All transforms are car-local.
  visual.group.updateMatrixWorld(true);
  for (const part of visual.group.children) {
    if (part instanceof Group && wheels.has(part)) continue;
    part.traverseVisible((mesh) => {
      if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return;
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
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
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

export function createTrafficLod(scene: Scene) {
  const models = new Map<string, BufferGeometry>();
  const low = new Map<VehicleVisual, Mesh>();
  const material = new MeshLambertMaterial({ vertexColors: true });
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
      low.set(visual, mesh);
    },
    update(visual: VehicleVisual, distanceSquared: number, lamps: number) {
      const mesh = low.get(visual);
      if (!mesh) return;
      // Preserve the actual night lights. Use hysteresis when cars meet.
      mesh.visible = lamps < 0.05 && distanceSquared > (mesh.visible ? 48 : 56) ** 2;
      visual.group.visible = !mesh.visible;
      if (mesh.visible) {
        mesh.position.copy(visual.group.position);
        mesh.quaternion.copy(visual.group.quaternion);
      }
    },
    remove(visual: VehicleVisual) {
      const mesh = low.get(visual);
      if (!mesh) return;
      scene.remove(mesh);
      visual.group.visible = true;
      low.delete(visual);
    },
    dispose() {
      for (const mesh of low.values()) scene.remove(mesh);
      low.clear();
      for (const geometry of models.values()) geometry.dispose();
      models.clear();
      material.dispose();
    },
  };
}
