import * as THREE from "three";

/**
 * Software-rasterizer occlusion culling for large static surfaces.
 *
 * SwiftShader spends much of its frame budget transforming vertices, so a
 * building tile or landmark hidden behind another surface still costs its full
 * triangle count. Large static meshes carry conservative WebGL2 occlusion
 * queries. After two consecutive empty results the mesh is hidden and a cheap
 * bounding-box proxy tests visibility every frame, so the mesh is back the
 * frame after it peeks out. Fast camera motion reveals hidden meshes before the
 * next frame is drawn and holds them visible while it lasts, so turning or
 * teleporting never shows a late pop-in. Hardware renderers never create a
 * culler.
 */

/** Only meshes at least this large are worth a visibility query. */
const MIN_TRIANGLES = 500;
/** Consecutive empty results required before hiding a mesh. */
const HIDE_AFTER = 2;
/** Frames between scans for newly arrived landmark meshes. */
const SCAN_INTERVAL = 20;
/** Frames a fast camera move keeps hidden candidates revealed. */
const MOTION_HOLD_FRAMES = 4;
/** Camera rotation (radians per frame) or movement (metres per frame) that counts as fast. */
const FAST_ROTATION = 0.035;
const FAST_MOVEMENT = 2;

const EXCLUDED_GROUPS = new Set([
  "lisboa-player",
  "lisbon-transit",
  "mapped-traffic-signals",
  "Ascensor da Bica",
  "props",
  "praca-furniture",
  "Lisbon pedestrians",
  "tagus-water",
  "tagus-mist",
  "lisboa-sky",
  "lisbon-street-glow",
  "Lamp light",
  "Ground contact",
  "Mission beacon",
]);

function trianglesOf(mesh: THREE.Mesh): number {
  const geometry = mesh.geometry;
  const count = geometry.index ? geometry.index.count : (geometry.attributes.position?.count ?? 0);
  return Math.floor(count / 3);
}

function isExcludedName(name: string): boolean {
  if (!name) return false;
  if (EXCLUDED_GROUPS.has(name)) return true;
  return name.startsWith("vehicle-") || name.startsWith("occlusion-");
}

/**
 * Whether a mesh is a large static opaque surface worth an occlusion query.
 * Water, sky, crowds, props and moving objects are drawn every frame and never
 * candidates; instanced and skinned batches are skipped because their bounds
 * change or span many instances.
 */
export function isOcclusionCandidate(mesh: THREE.Mesh): boolean {
  if (mesh instanceof THREE.InstancedMesh || mesh instanceof THREE.SkinnedMesh) return false;
  if (!mesh.visible || mesh.frustumCulled === false) return false;
  if (Array.isArray(mesh.material)) return false;
  const material = mesh.material as THREE.Material | undefined;
  if (!material || material.visible === false) return false;
  if (material.transparent || material.depthWrite === false || material.depthTest === false)
    return false;
  if (material.alphaTest > 0) return false;
  for (let part: THREE.Object3D | null = mesh; part; part = part.parent) {
    if (isExcludedName(part.name)) return false;
  }
  return trianglesOf(mesh) >= MIN_TRIANGLES;
}

interface Candidate {
  readonly object: THREE.Mesh;
  readonly proxy: THREE.Mesh;
  readonly query: WebGLQuery;
  readonly before: THREE.Object3D["onBeforeRender"];
  readonly after: THREE.Object3D["onAfterRender"];
  pending: boolean;
  begun: boolean;
  source: "object" | "proxy";
  hidden: boolean;
  streak: number;
}

export interface SoftwareOcclusionStats {
  readonly candidates: number;
  readonly hidden: number;
  readonly queries: number;
  readonly frames: number;
}

export interface SoftwareOcclusionCuller {
  /** Resolves finished queries and enrolls new landmark meshes. Call before rendering. */
  update(scene: THREE.Object3D): void;
  /** Reads the camera each render; a fast move reveals hidden candidates. */
  onBeforeRender(camera: THREE.Camera): void;
  /** Releases queries and proxies for candidates no longer under `scene`. */
  releaseDetached(scene: THREE.Object3D): void;
  dispose(): void;
  readonly stats: SoftwareOcclusionStats;
}

function rootOf(object: THREE.Object3D): THREE.Object3D {
  let root = object;
  while (root.parent) root = root.parent;
  return root;
}

export function createSoftwareOcclusionCuller(
  renderer: THREE.WebGLRenderer,
): SoftwareOcclusionCuller {
  const gl = renderer.getContext() as WebGL2RenderingContext | undefined;
  const supported = Boolean(
    gl &&
    typeof gl.createQuery === "function" &&
    typeof gl.beginQuery === "function" &&
    typeof gl.endQuery === "function" &&
    typeof gl.getQueryParameter === "function" &&
    typeof gl.ANY_SAMPLES_PASSED_CONSERVATIVE === "number",
  );
  const candidates: Candidate[] = [];
  const enrolled = new WeakSet<THREE.Object3D>();
  let proxyGeometry: THREE.BoxGeometry | undefined;
  let proxyMaterial: THREE.MeshBasicMaterial | undefined;
  let frame = 0;
  let holdUntil = -1;
  let disposed = false;
  let queryCount = 0;
  const cameraQuaternion = new THREE.Quaternion();
  const cameraPosition = new THREE.Vector3();
  const lastQuaternion = new THREE.Quaternion();
  const lastPosition = new THREE.Vector3();
  let hasCamera = false;
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();

  function proxyResources(): { geometry: THREE.BoxGeometry; material: THREE.MeshBasicMaterial } {
    if (!proxyGeometry) {
      proxyGeometry = new THREE.BoxGeometry(1, 1, 1);
      proxyGeometry.name = "occlusion-proxy";
    }
    if (!proxyMaterial) {
      proxyMaterial = new THREE.MeshBasicMaterial({
        color: 0x000000,
        colorWrite: false,
        depthWrite: false,
        depthTest: true,
        fog: false,
        toneMapped: false,
        transparent: false,
        side: THREE.DoubleSide,
      });
      proxyMaterial.name = "occlusion-proxy";
    }
    return { geometry: proxyGeometry, material: proxyMaterial };
  }

  function begin(candidate: Candidate, source: "object" | "proxy"): void {
    if (candidate.begun || candidate.pending) return;
    gl!.beginQuery(gl!.ANY_SAMPLES_PASSED_CONSERVATIVE, candidate.query);
    candidate.begun = true;
    candidate.source = source;
  }

  function end(candidate: Candidate): void {
    if (!candidate.begun) return;
    gl!.endQuery(gl!.ANY_SAMPLES_PASSED_CONSERVATIVE);
    candidate.begun = false;
    candidate.pending = true;
  }

  function hide(candidate: Candidate, scene: THREE.Object3D): void {
    if (candidate.hidden) return;
    candidate.hidden = true;
    candidate.streak = 0;
    candidate.object.visible = false;
    candidate.proxy.visible = true;
    if (!candidate.proxy.parent) scene.add(candidate.proxy);
  }

  function show(candidate: Candidate): void {
    if (!candidate.hidden) return;
    candidate.hidden = false;
    candidate.streak = 0;
    candidate.object.visible = true;
    candidate.proxy.visible = false;
  }

  function release(candidate: Candidate, index: number): void {
    if (candidate.hidden) candidate.object.visible = true;
    candidate.object.onBeforeRender = candidate.before;
    candidate.object.onAfterRender = candidate.after;
    candidate.proxy.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
    candidate.proxy.onAfterRender = THREE.Object3D.prototype.onAfterRender;
    candidate.proxy.removeFromParent();
    gl!.deleteQuery(candidate.query);
    candidates.splice(index, 1);
  }

  function enroll(scene: THREE.Object3D): void {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || enrolled.has(object)) return;
      if (!isOcclusionCandidate(object)) return;
      enrolled.add(object);
      box.setFromObject(object);
      if (box.isEmpty()) return;
      box.getSize(size);
      box.getCenter(center);
      if (!Number.isFinite(size.x + size.y + size.z)) return;
      size.x = Math.max(size.x, 0.25);
      size.y = Math.max(size.y, 0.25);
      size.z = Math.max(size.z, 0.25);
      const query = gl!.createQuery();
      if (!query) return;
      queryCount++;
      const { geometry, material } = proxyResources();
      const proxy = new THREE.Mesh(geometry, material);
      proxy.name = "occlusion-proxy";
      proxy.visible = false;
      proxy.matrixAutoUpdate = false;
      proxy.position.copy(center);
      proxy.scale.copy(size);
      proxy.updateMatrix();
      // Tested after the opaque world (buildings -2, roads -1, water 3, terrain 4) and before the sky.
      proxy.renderOrder = 5;
      const before = object.onBeforeRender;
      const after = object.onAfterRender;
      const candidate: Candidate = {
        object,
        proxy,
        query,
        before,
        after,
        pending: false,
        begun: false,
        source: "object",
        hidden: false,
        streak: 0,
      };
      object.onBeforeRender = function (this: THREE.Object3D, ...args) {
        before.apply(this, args);
        begin(candidate, "object");
      };
      object.onAfterRender = function (this: THREE.Object3D, ...args) {
        end(candidate);
        after.apply(this, args);
      };
      proxy.onBeforeRender = () => begin(candidate, "proxy");
      proxy.onAfterRender = () => end(candidate);
      candidates.push(candidate);
    });
  }

  function resolve(scene: THREE.Object3D): void {
    for (let index = candidates.length - 1; index >= 0; index--) {
      const candidate = candidates[index]!;
      if (!candidate.pending) continue;
      const available = gl!.getQueryParameter(candidate.query, gl!.QUERY_RESULT_AVAILABLE);
      if (!available) continue;
      const passed = Number(gl!.getQueryParameter(candidate.query, gl!.QUERY_RESULT)) > 0;
      candidate.pending = false;
      if (candidate.source === "proxy") {
        if (passed && candidate.hidden) show(candidate);
        continue;
      }
      if (candidate.hidden) continue;
      if (passed) {
        candidate.streak = 0;
        continue;
      }
      candidate.streak++;
      if (candidate.streak >= HIDE_AFTER && frame > holdUntil) hide(candidate, scene);
    }
  }

  function revealAll(): void {
    for (const candidate of candidates) {
      if (!candidate.hidden) continue;
      candidate.hidden = false;
      candidate.streak = 0;
      candidate.object.visible = true;
      candidate.proxy.visible = false;
    }
  }

  return {
    update(scene) {
      if (disposed || !supported) return;
      frame++;
      if (frame === 1 || frame % SCAN_INTERVAL === 0) enroll(scene);
      resolve(scene);
    },
    onBeforeRender(camera) {
      if (disposed || !supported) return;
      camera.getWorldQuaternion(cameraQuaternion);
      camera.getWorldPosition(cameraPosition);
      if (hasCamera) {
        const dot = Math.min(1, Math.abs(cameraQuaternion.dot(lastQuaternion)));
        const rotation = 2 * Math.acos(dot);
        const movement = cameraPosition.distanceTo(lastPosition);
        if (rotation > FAST_ROTATION || movement > FAST_MOVEMENT) {
          revealAll();
          holdUntil = frame + MOTION_HOLD_FRAMES;
        }
      }
      lastQuaternion.copy(cameraQuaternion);
      lastPosition.copy(cameraPosition);
      hasCamera = true;
    },
    releaseDetached(scene) {
      if (disposed || !supported) return;
      for (let index = candidates.length - 1; index >= 0; index--) {
        const candidate = candidates[index]!;
        if (rootOf(candidate.object) !== scene) release(candidate, index);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let index = candidates.length - 1; index >= 0; index--) {
        release(candidates[index]!, index);
      }
      proxyGeometry?.dispose();
      proxyMaterial?.dispose();
      proxyGeometry = undefined;
      proxyMaterial = undefined;
      hasCamera = false;
    },
    get stats() {
      let hidden = 0;
      for (const candidate of candidates) if (candidate.hidden) hidden++;
      return { candidates: candidates.length, hidden, queries: queryCount, frames: frame };
    },
  };
}
