import * as THREE from "three";
import art from "../art/gunfire.json";
import { artGeometry } from "../art/mesh";
import { dentPoint, type Dents } from "./damage-visual";
import type { VehiclePart } from "./gunfire";

export interface BulletStrike {
  readonly distance: number;
  /** World space. */
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  /** Chassis space. */
  readonly local: THREE.Vector3;
  readonly part: VehiclePart;
  /** Index of the wheel that was struck. */
  readonly wheel?: number;
  readonly mesh: THREE.Mesh;
  readonly face: number;
}

export type BulletResult = "mark" | "crack" | "shatter" | "lamp" | "none";

/** What each live paint is to a bullet. Paints left out are bodywork. */
export interface BulletPaints {
  readonly glass: THREE.Material;
  readonly lamps: readonly THREE.Material[];
  /** Reflectors and bezels: struck beside a lens, the lamp goes too. */
  readonly housings: readonly THREE.Material[];
  readonly tyre: THREE.Material;
  readonly people: readonly THREE.Material[];
  /** Upholstery: a bullet stops in it without leaving a hole in metal. */
  readonly soft: readonly THREE.Material[];
}

const MAX_MARKS = 24;
/** A lamp unit reaches this far round its lenses. */
const HOUSING_M = 0.08;
/** A laminated windscreen holds this many stars before it caves in. */
const WINDSCREEN_HITS = 6;
/** Longer than this along the car, a pane is a coach's wrap-around glazing and holds. */
const WRAP_LENGTH_M = 3;
const MARK_SCALE = { metal: 1.08, glass: 1.1 } as const;

type Kind = "metal" | "glass";
interface Pane {
  readonly box: THREE.Box3;
  readonly laminated: boolean;
  readonly unbreakable: boolean;
  hits: number;
  broken: boolean;
}
interface Panes {
  /** Which pane each triangle of the mesh belongs to. */
  readonly of: Uint16Array;
  readonly list: Pane[];
  /** Broken lamps keep their shape, unlit, in the same moving vertices. */
  dark?: THREE.Mesh;
}

let patches: Record<Kind, THREE.BufferGeometry> | undefined;
/** The Blender marks as loose triangles, flat on +Y. */
function markPatches() {
  if (patches) return patches;
  const loose = (name: Kind) => {
    const geometry = artGeometry(art, name).toNonIndexed();
    geometry.scale(MARK_SCALE[name], 1, MARK_SCALE[name]);
    geometry.computeBoundingSphere();
    return geometry;
  };
  return (patches = { metal: loose("metal"), glass: loose("glass") });
}

/** Group a mesh's triangles into connected panes, joining vertices that coincide. */
export function findPanes(geometry: THREE.BufferGeometry, front: number) {
  const position = geometry.getAttribute("position");
  const triangles = position.count / 3;
  const parent = Int32Array.from({ length: triangles }, (_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const owner = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map((v) => Math.round(v * 1000))
      .join();
    const triangle = Math.floor(i / 3);
    const other = owner.get(key);
    if (other === undefined) owner.set(key, triangle);
    else parent[root(triangle)] = root(other);
  }
  const ids = new Map<number, number>();
  const boxes: THREE.Box3[] = [];
  const of = new Uint16Array(triangles);
  const point = new THREE.Vector3();
  for (let t = 0; t < triangles; t++) {
    const top = root(t);
    let id = ids.get(top);
    if (id === undefined) {
      id = ids.size;
      ids.set(top, id);
      boxes.push(new THREE.Box3());
    }
    of[t] = id;
    for (let k = 0; k < 3; k++)
      boxes[id]!.expandByPoint(point.fromBufferAttribute(position, t * 3 + k));
  }
  const list = boxes.map((box): Pane => {
    const wide = box.max.x - box.min.x;
    const long = box.max.z - box.min.z;
    return {
      box,
      laminated: box.min.z < front && wide > long,
      unbreakable: long > WRAP_LENGTH_M,
      hits: 0,
      broken: false,
    };
  });
  return { of, list };
}

/**
 * Where bullets land on a car and what they leave there. The shot is tested
 * against the drawn triangles, so it meets the windows and lamps the player
 * sees, and a shattered pane really is open. Everything here is created on the
 * first hit; an unharmed car costs nothing.
 */
export function createBulletVisual(
  root: THREE.Group,
  wheels: readonly { readonly pivot: THREE.Object3D }[],
  halfExtents: { readonly x: number; readonly z: number },
  paints: BulletPaints,
  engineAt: (point: THREE.Vector3) => boolean,
  prepare: (mesh: THREE.Mesh) => void,
) {
  const panes = new Map<THREE.Mesh, Panes>();
  const bounds = new THREE.Box3();
  const raycaster = new THREE.Raycaster();
  const inverse = new THREE.Matrix4();
  const basis = new THREE.Matrix4();
  const localRay = new THREE.Ray();
  const point = new THREE.Vector3();
  let brokenBeams = 0;
  let slot = 0;
  let marks: THREE.Mesh | undefined;
  let base: Float32Array | undefined;
  let next = 0;
  const slots: ({ mesh: THREE.Mesh; pane: number } | undefined)[] = [];
  let last: Dents = { front: 0, rear: 0, left: 0, right: 0 };

  function measure() {
    root.updateWorldMatrix(true, true);
    inverse.copy(root.matrixWorld).invert();
    const box = new THREE.Box3();
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object === marks) return;
      object.geometry.computeBoundingBox();
      box.copy(object.geometry.boundingBox!);
      bounds.union(box.applyMatrix4(basis.multiplyMatrices(inverse, object.matrixWorld)));
    });
  }

  function partOf(mesh: THREE.Mesh, local: THREE.Vector3) {
    for (let o: THREE.Object3D | null = mesh; o && o !== root; o = o.parent) {
      const wheel = wheels.findIndex(({ pivot }) => pivot === o);
      if (wheel >= 0)
        return { part: mesh.material === paints.tyre ? "tyre" : "wheel", wheel } as const;
    }
    const material = mesh.material as THREE.Material;
    if (material === paints.glass) return { part: "glass" } as const;
    if (paints.lamps.includes(material)) return { part: "lamp" } as const;
    if (paints.housings.includes(material) && lampsNear(root.localToWorld(local.clone())).length)
      return { part: "lamp" } as const;
    if (paints.people.includes(material)) return { part: "rider" } as const;
    return { part: engineAt(local) ? "engine" : "body" } as const;
  }

  /** Meshes a bullet can meet: not the marks, nor the people inside a closed cabin. */
  function targets() {
    const found: THREE.Mesh[] = [];
    const visit = (object: THREE.Object3D) => {
      if (object === marks || object.name === "vehicle:cabin") return;
      // The root itself is hidden while the distant model stands in for it.
      if (object !== root && !object.visible) return;
      if (object instanceof THREE.Mesh) found.push(object);
      for (const child of object.children) visit(child);
    };
    visit(root);
    return found;
  }

  /** Distance to the box round the car: cheap enough to ask every frame. */
  function boxDistance(ray: THREE.Ray, range: number) {
    if (bounds.isEmpty()) measure();
    else root.updateWorldMatrix(true, false);
    inverse.copy(root.matrixWorld).invert();
    localRay.copy(ray).applyMatrix4(inverse);
    if (bounds.containsPoint(localRay.origin)) return 0;
    const distance = localRay.intersectBox(bounds, point)?.distanceTo(localRay.origin);
    return distance !== undefined && distance <= range ? distance : undefined;
  }

  function strike(ray: THREE.Ray, range: number): BulletStrike | undefined {
    if (boxDistance(ray, range) === undefined) return undefined;
    root.updateWorldMatrix(true, true);
    inverse.copy(root.matrixWorld).invert();
    raycaster.ray.copy(ray);
    raycaster.near = 0;
    raycaster.far = range;
    const hit = raycaster.intersectObjects(targets(), false)[0];
    if (!hit || !hit.face) return undefined;
    const mesh = hit.object as THREE.Mesh;
    const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
    if (normal.dot(ray.direction) > 0) normal.negate();
    const local = hit.point.clone().applyMatrix4(inverse);
    return {
      distance: hit.distance,
      point: hit.point.clone(),
      normal,
      local,
      ...partOf(mesh, local),
      mesh,
      face: Math.floor(hit.face.a / 3),
    };
  }

  function panesOf(mesh: THREE.Mesh) {
    let found = panes.get(mesh);
    if (!found) {
      found = findPanes(mesh.geometry, -halfExtents.z * 0.25);
      panes.set(mesh, found);
    }
    return found;
  }

  /** Working lenses in the lamp unit at a world point. */
  function lampsNear(at: THREE.Vector3) {
    const found: { mesh: THREE.Mesh; entry: Panes; panes: Pane[] }[] = [];
    for (const mesh of targets()) {
      if (!paints.lamps.includes(mesh.material as THREE.Material)) continue;
      const entry = panesOf(mesh);
      const near = mesh.worldToLocal(at.clone());
      const lit = entry.list.filter(
        ({ broken, box }) => !broken && box.distanceToPoint(near) < HOUSING_M,
      );
      if (lit.length) found.push({ mesh, entry, panes: lit });
    }
    return found;
  }

  /** Draw only the panes still standing; positions stay shared with the dents. */
  function redraw(mesh: THREE.Mesh, entry: Panes, lamp: boolean) {
    const whole: number[] = [];
    const gone: number[] = [];
    for (let t = 0; t < entry.of.length; t++)
      (entry.list[entry.of[t]!]!.broken ? gone : whole).push(t * 3, t * 3 + 1, t * 3 + 2);
    mesh.geometry.setIndex(gone.length ? whole : null);
    mesh.visible = whole.length > 0;
    if (!lamp) return;
    if (!entry.dark) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", mesh.geometry.getAttribute("position"));
      geometry.setAttribute("normal", mesh.geometry.getAttribute("normal"));
      entry.dark = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.42, metalness: 0.35 }),
      );
      entry.dark.name = "vehicle:broken-lamp";
      entry.dark.userData.sharedVertices = true;
      prepare(entry.dark);
      mesh.parent!.add(entry.dark);
      entry.dark.position.copy(mesh.position);
      entry.dark.quaternion.copy(mesh.quaternion);
      entry.dark.scale.copy(mesh.scale);
      entry.dark.updateMatrixWorld(true);
    }
    entry.dark.geometry.setIndex(gone);
    entry.dark.visible = gone.length > 0;
  }

  function createMarks() {
    slot = Math.max(
      ...Object.values(markPatches()).map((patch) => patch.getAttribute("position").count),
    );
    const geometry = new THREE.BufferGeometry();
    const buffer = () =>
      new THREE.BufferAttribute(new Float32Array(MAX_MARKS * slot * 3), 3).setUsage(
        THREE.DynamicDrawUsage,
      );
    geometry.setAttribute("position", buffer());
    geometry.setAttribute("normal", buffer());
    geometry.setAttribute("color", buffer());
    base = new Float32Array(MAX_MARKS * slot * 3);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.5,
        metalness: 0.25,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.name = "vehicle:bullet-marks";
    // Over the glass, which does not write depth.
    mesh.renderOrder = 1;
    prepare(mesh);
    root.add(mesh);
    return mesh;
  }

  /** Lay a mark over the struck surface, following its curve. */
  function mark(kind: Kind, hit: BulletStrike, pane: number) {
    marks ??= createMarks();
    const patch = markPatches()[kind];
    const reach = patch.boundingSphere!.radius + patch.boundingSphere!.center.length();
    root.updateWorldMatrix(true, true);
    inverse.copy(root.matrixWorld).invert();
    basis.multiplyMatrices(inverse, hit.mesh.matrixWorld);
    const normal = hit.normal.clone().transformDirection(inverse);
    const spin = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      next * 2.39996,
    );
    const turn = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal)
      .multiply(spin);

    const near: THREE.Vector3[] = [];
    const source = hit.mesh.geometry.getAttribute("position");
    const index = hit.mesh.geometry.index;
    const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere(hit.local, reach);
    for (let i = 0; i < (index?.count ?? source.count); i += 3) {
      for (let k = 0; k < 3; k++)
        corners[k]!.fromBufferAttribute(source, index ? index.getX(i + k) : i + k).applyMatrix4(
          basis,
        );
      if (box.setFromPoints(corners).intersectsSphere(sphere))
        near.push(...corners.map((corner) => corner.clone()));
    }

    const from = patch.getAttribute("position");
    const normals = patch.getAttribute("normal");
    const colors = patch.getAttribute("color");
    const out = marks.geometry;
    const outNormal = out.getAttribute("normal") as THREE.BufferAttribute;
    const outColor = out.getAttribute("color") as THREE.BufferAttribute;
    const start = next * slot;
    const probe = new THREE.Ray();
    probe.direction.copy(normal).negate();
    const landed = new THREE.Vector3();
    const settle = (vertex: THREE.Vector3) => {
      const height = vertex.y;
      vertex.y = 0;
      vertex.applyQuaternion(turn).add(hit.local);
      probe.origin.copy(vertex).addScaledVector(normal, 0.12);
      let depth = 0.24;
      for (let i = 0; i < near.length; i += 3)
        if (probe.intersectTriangle(near[i]!, near[i + 1]!, near[i + 2]!, false, landed))
          depth = Math.min(depth, landed.distanceTo(probe.origin));
      vertex.copy(probe.origin).addScaledVector(normal, height - depth);
      return depth < 0.24;
    };
    base!.fill(0, start * 3, (start + slot) * 3);
    for (let i = 0; i < from.count; i += 3) {
      const triangle = corners.map((corner, k) => corner.fromBufferAttribute(from, i + k));
      // Off the edge of the panel there is nothing to mark.
      if (!triangle.map(settle).every(Boolean)) continue;
      for (const [k, vertex] of triangle.entries()) {
        undent(vertex);
        vertex.toArray(base!, (start + i + k) * 3);
        point.fromBufferAttribute(normals, i + k).applyQuaternion(turn);
        outNormal.setXYZ(start + i + k, point.x, point.y, point.z);
        outColor.setXYZ(start + i + k, colors.getX(i + k), colors.getY(i + k), colors.getZ(i + k));
      }
    }
    slots[next] = { mesh: hit.mesh, pane };
    next = (next + 1) % MAX_MARKS;
    outNormal.needsUpdate = outColor.needsUpdate = true;
    place();
  }

  /** Where this point of a crumpled panel was before the crash. */
  function undent(vertex: THREE.Vector3) {
    if (!(last.front || last.rear || last.left || last.right)) return;
    const target = vertex.clone();
    for (let i = 0; i < 5; i++) {
      dentPoint(point.copy(vertex), last, halfExtents.x, halfExtents.z);
      vertex.add(target).sub(point);
    }
  }

  function place() {
    if (!marks || !base) return;
    const position = marks.geometry.getAttribute("position") as THREE.BufferAttribute;
    const dented = Boolean(last.front || last.rear || last.left || last.right);
    if (!dented) position.array.set(base);
    else
      for (let i = 0; i < position.count; i++) {
        point.fromArray(base, i * 3);
        // Unused triangles stay folded up at one point.
        if (point.lengthSq() > 0) dentPoint(point, last, halfExtents.x, halfExtents.z);
        point.toArray(position.array, i * 3);
      }
    position.needsUpdate = true;
    marks.geometry.setDrawRange(0, slots.length * slot);
    marks.geometry.computeBoundingSphere();
    marks.visible = slots.some(Boolean);
  }

  function clearPane(mesh: THREE.Mesh, pane: number) {
    for (const [i, entry] of slots.entries())
      if (entry?.mesh === mesh && entry.pane === pane) {
        base!.fill(0, i * slot * 3, (i + 1) * slot * 3);
        slots[i] = undefined;
      }
    place();
  }

  return {
    boxDistance,
    strike,
    get beamStrength() {
      return brokenBeams === 3 ? 0 : brokenBeams ? 0.5 : 1;
    },
    /** Leaves the mark, crack or broken pane for a strike from this frame. */
    hit(hit: BulletStrike): BulletResult {
      if (hit.wheel !== undefined || hit.part === "rider") return "none";
      if (hit.part === "lamp") {
        for (const { mesh, entry, panes: lit } of lampsNear(hit.point)) {
          if (mesh.material === paints.lamps[0] && hit.local.z < -halfExtents.z * 0.4) {
            brokenBeams |= Math.abs(hit.local.x) < 0.12 ? 3 : hit.local.x < 0 ? 1 : 2;
          }
          for (const lens of lit) lens.broken = true;
          redraw(mesh, entry, true);
        }
        return "lamp";
      }
      const material = hit.mesh.material as THREE.Material;
      if (hit.mesh.userData.sharedVertices || paints.soft.includes(material)) return "none";
      if (hit.part !== "glass") {
        mark("metal", hit, -1);
        return "mark";
      }
      const entry = panesOf(hit.mesh);
      const id = entry.of[hit.face]!;
      const pane = entry.list[id]!;
      pane.hits++;
      if (pane.unbreakable || (pane.laminated && pane.hits < WINDSCREEN_HITS)) {
        mark("glass", hit, id);
        return "crack";
      }
      pane.broken = true;
      clearPane(hit.mesh, id);
      redraw(hit.mesh, entry, false);
      return "shatter";
    },
    /** Keeps the marks on the metal as a crash pushes it in. */
    dent(dents: Dents) {
      last = { ...dents };
      place();
    },
    repair() {
      brokenBeams = 0;
      for (const [mesh, entry] of panes) {
        for (const pane of entry.list) {
          pane.hits = 0;
          pane.broken = false;
        }
        redraw(mesh, entry, Boolean(entry.dark));
      }
      base?.fill(0);
      slots.length = 0;
      next = 0;
      place();
    },
    get state() {
      let broken = 0;
      let cracked = 0;
      for (const { list } of panes.values())
        for (const pane of list) {
          if (pane.broken) broken++;
          else if (pane.hits) cracked++;
        }
      return { marks: slots.filter(Boolean).length, broken, cracked };
    },
  };
}
