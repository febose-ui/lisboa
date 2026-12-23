import * as THREE from "three";

/**
 * Software-rasterizer occlusion culling. SwiftShader spends most of its frame
 * budget transforming vertices, so a landmark hidden behind a wall still costs
 * its full triangle count. Each large static mesh is wrapped in a conservative
 * WebGL2 occlusion query; a mesh that produced no samples is hidden and only
 * re-tested every few frames.
 */

const MIN_TRIANGLES = 500;
const RETEST_FRAMES = 20;
const SCAN_INTERVAL = 15;

const DYNAMIC_GROUPS = new Set([
  "vehicle-",
  "lisboa-player",
  "lisbon-transit",
  "mapped-traffic-signals",
  "Ascensor da Bica",
  "props",
  "praca-furniture",
  "Lamp light",
  "Ground contact",
  "Mission beacon",
]);

function trianglesOf(mesh: THREE.Mesh): number {
  const geometry = mesh.geometry;
  const count = geometry.index ? geometry.index.count : (geometry.attributes.position?.count ?? 0);
  const triangles = Math.floor(count / 3);
  return mesh instanceof THREE.InstancedMesh ? triangles * mesh.count : triangles;
}

/** Whether a mesh is worth an occlusion query and safe to hide for a frame. */
export function isOcclusionCandidate(mesh: THREE.Mesh): boolean {
  if (Array.isArray(mesh.material)) return false;
  const material = mesh.material as THREE.Material | undefined;
  if (!material) return false;
  if (material.transparent || material.depthWrite === false || material.depthTest === false)
    return false;
  if (material.userData?.softwareLit) return false;
  if (mesh.name === "lisboa-sky" || mesh.name === "tagus-water" || mesh.name === "tagus-mist")
    return false;
  for (let part: THREE.Object3D | null = mesh; part; part = part.parent) {
    const name = part.name;
    if (!name) continue;
    if (DYNAMIC_GROUPS.has(name) || name.startsWith("vehicle-")) return false;
  }
  return trianglesOf(mesh) >= MIN_TRIANGLES;
}

interface Candidate {
  readonly object: THREE.Mesh;
  readonly query: WebGLQuery;
  inFlight: boolean;
  open: boolean;
  culled: boolean;
  retestAt: number;
}

export interface SoftwareOcclusionCuller {
  /** Polls finished queries and enrolls new large meshes. Call before rendering. */
  update(scene: THREE.Object3D): void;
  dispose(): void;
}

/**
 * Keeps only the nearest `max` instances of an instanced mesh, compacting the
 * matrix, colour and `gait` arrays in place. The pedestrian batch rewrites its
 * instances every frame, so this runs after its update and before rendering.
 */
export function limitInstancesByDistance(
  mesh: THREE.InstancedMesh,
  focus: { readonly x: number; readonly z: number },
  max: number,
): number {
  const count = mesh.count;
  if (count <= max) return count;
  const matrices = mesh.instanceMatrix.array as Float32Array;
  const colors = mesh.instanceColor?.array as Float32Array | undefined;
  const gait = mesh.geometry.getAttribute("gait") as THREE.InstancedBufferAttribute | undefined;
  const order = Array.from({ length: count }, (_, index) => index);
  const distance = (index: number): number => {
    const dx = (matrices[index * 16 + 12] as number) - focus.x;
    const dz = (matrices[index * 16 + 14] as number) - focus.z;
    return dx * dx + dz * dz;
  };
  order.sort((a, b) => distance(a) - distance(b));
  const keep = order.slice(0, max).sort((a, b) => a - b);
  for (let to = 0; to < keep.length; to++) {
    const from = keep[to] as number;
    if (from === to) continue;
    matrices.copyWithin(to * 16, from * 16, from * 16 + 16);
    if (colors) colors.copyWithin(to * 3, from * 3, from * 3 + 3);
    if (gait) (gait.array as Float32Array).copyWithin(to * 2, from * 2, from * 2 + 2);
  }
  mesh.count = keep.length;
  return keep.length;
}

const pedestrianBatches = new WeakMap<THREE.Object3D, THREE.InstancedMesh>();

/** Caps the software pedestrian batch to the nearest instances around the focus. */
export function limitSoftwarePedestrians(
  scene: THREE.Object3D,
  focus: { readonly x: number; readonly z: number },
  max = 24,
): number {
  let mesh = pedestrianBatches.get(scene);
  if (!mesh) {
    scene.traverse((object) => {
      if (!mesh && object instanceof THREE.InstancedMesh && object.name === "Lisbon pedestrians")
        mesh = object;
    });
    if (!mesh) return 0;
    pedestrianBatches.set(scene, mesh);
  }
  return limitInstancesByDistance(mesh, focus, max);
}

export function createSoftwareOcclusionCuller(
  renderer: THREE.WebGLRenderer,
): SoftwareOcclusionCuller {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const supported =
    typeof gl.createQuery === "function" &&
    typeof gl.beginQuery === "function" &&
    typeof gl.ANY_SAMPLES_PASSED_CONSERVATIVE === "number";
  const enrolled = new WeakSet<THREE.Object3D>();
  const candidates: Candidate[] = [];
  let frame = 0;

  function enroll(scene: THREE.Object3D): void {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || enrolled.has(object)) return;
      if (!isOcclusionCandidate(object)) return;
      enrolled.add(object);
      const query = gl.createQuery();
      if (!query) return;
      const candidate: Candidate = {
        object,
        query,
        inFlight: false,
        open: false,
        culled: false,
        retestAt: 0,
      };
      const originalBefore = object.onBeforeRender;
      const originalAfter = object.onAfterRender;
      object.onBeforeRender = function (...args) {
        originalBefore.apply(object, args);
        if (candidate.open || candidate.inFlight) return;
        gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, query);
        candidate.open = true;
      };
      object.onAfterRender = function (...args) {
        originalAfter.apply(object, args);
        if (!candidate.open) return;
        gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
        candidate.open = false;
        candidate.inFlight = true;
      };
      // Draw after buildings, terrain and water so occluders are already in
      // the depth buffer when the query runs.
      object.renderOrder = 2;
      candidates.push(candidate);
    });
  }

  return {
    update(scene) {
      if (!supported) return;
      frame++;
      if (frame === 1 || frame % SCAN_INTERVAL === 0) enroll(scene);
      for (let index = candidates.length - 1; index >= 0; index--) {
        const candidate = candidates[index]!;
        const object = candidate.object;
        let root: THREE.Object3D | null = object;
        while (root.parent) root = root.parent;
        if (root !== scene) {
          gl.deleteQuery(candidate.query);
          candidates.splice(index, 1);
          continue;
        }
        if (candidate.inFlight) {
          if (!gl.getQueryParameter(candidate.query, gl.QUERY_RESULT_AVAILABLE)) continue;
          const passed = gl.getQueryParameter(candidate.query, gl.QUERY_RESULT) > 0;
          candidate.inFlight = false;
          if (passed) {
            candidate.culled = false;
            if (!object.visible) object.visible = true;
          } else {
            candidate.culled = true;
            object.visible = false;
            candidate.retestAt = frame + RETEST_FRAMES;
          }
          continue;
        }
        if (!candidate.culled || frame < candidate.retestAt) continue;
        if (object instanceof THREE.InstancedMesh && object.count === 0) {
          candidate.culled = false;
          continue;
        }
        object.visible = true;
        candidate.retestAt = frame + RETEST_FRAMES;
      }
    },
    dispose() {
      for (const candidate of candidates) gl.deleteQuery(candidate.query);
      candidates.length = 0;
    },
  };
}
