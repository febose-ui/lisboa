import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  createSoftwareOcclusionCuller,
  isOcclusionCandidate,
  type SoftwareOcclusionCuller,
} from "./software-occlusion";

interface FakeQuery {
  readonly id: number;
  begun: boolean;
  ended: boolean;
  available: boolean;
  result: number;
  deleted: boolean;
  begins: number;
}

class FakeWebGL2 {
  readonly ANY_SAMPLES_PASSED_CONSERVATIVE = 0x8c2d;
  readonly QUERY_RESULT_AVAILABLE = 0x8867;
  readonly QUERY_RESULT = 0x8866;
  readonly queries: FakeQuery[] = [];
  private active: FakeQuery | undefined;

  createQuery(): FakeQuery {
    const query: FakeQuery = {
      id: this.queries.length,
      begun: false,
      ended: false,
      available: false,
      result: 0,
      deleted: false,
      begins: 0,
    };
    this.queries.push(query);
    return query;
  }

  beginQuery(target: number, query: FakeQuery): void {
    void target;
    query.begun = true;
    query.begins++;
    this.active = query;
  }

  endQuery(target: number): void {
    void target;
    if (this.active) this.active.ended = true;
    this.active = undefined;
  }

  getQueryParameter(query: FakeQuery, name: number): boolean | number {
    return name === this.QUERY_RESULT_AVAILABLE ? query.available : query.result;
  }

  deleteQuery(query: FakeQuery): void {
    query.deleted = true;
  }

  finish(result: number, index = 0): void {
    const query = this.queries[index]!;
    query.available = true;
    query.result = result;
  }
}

function rendererWith(gl: unknown): THREE.WebGLRenderer {
  return { getContext: () => gl } as unknown as THREE.WebGLRenderer;
}

function bigMesh(
  name = "arcade:carved",
  material: THREE.Material = new THREE.MeshLambertMaterial(),
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8, 8, 8, 8), material);
  mesh.name = name;
  return mesh;
}

const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.2, 6500);

function draw(object: THREE.Object3D, renderer: THREE.WebGLRenderer): void {
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial();
  object.onBeforeRender(renderer, new THREE.Scene(), camera, geometry, material, null as never);
  object.onAfterRender(renderer, new THREE.Scene(), camera, geometry, material, null as never);
}

function setup() {
  const gl = new FakeWebGL2();
  const renderer = rendererWith(gl);
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.name = "Praça do Comércio galleries";
  const mesh = bigMesh();
  group.add(mesh);
  scene.add(group);
  const culler = createSoftwareOcclusionCuller(renderer);
  return { gl, renderer, scene, group, mesh, culler };
}

function hideMesh(ctx: ReturnType<typeof setup>): void {
  const { gl, renderer, scene, mesh, culler } = ctx;
  culler.update(scene);
  for (let round = 0; round < 2; round++) {
    draw(mesh, renderer);
    gl.finish(0);
    culler.update(scene);
  }
  expect(mesh.visible).toBe(false);
  const proxy = scene.children.find((child) => child.name === "occlusion-proxy")!;
  expect(proxy.visible).toBe(true);
  draw(proxy, renderer);
  gl.finish(0);
  culler.update(scene);
}

describe("software occlusion candidates", () => {
  it("enrolls large static opaque landmarks and world tiles", () => {
    expect(isOcclusionCandidate(bigMesh("arcade:carved"))).toBe(true);
    expect(isOcclusionCandidate(bigMesh("ponte:steel:0"))).toBe(true);
    expect(isOcclusionCandidate(bigMesh("terrain:0,0:lod0"))).toBe(true);
    expect(isOcclusionCandidate(bigMesh("buildings:0,0:lod0"))).toBe(true);
    expect(isOcclusionCandidate(bigMesh("road-surface"))).toBe(true);
  });

  it("skips small, instanced, transparent, unlit-detail and dynamic meshes", () => {
    expect(isOcclusionCandidate(bigMesh("small"))).toBe(true);
    const small = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial());
    expect(isOcclusionCandidate(small)).toBe(false);

    const instanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(8, 8, 8, 8, 8, 8),
      new THREE.MeshBasicMaterial(),
      10,
    );
    instanced.name = "trees";
    expect(isOcclusionCandidate(instanced)).toBe(false);

    const transparent = bigMesh(
      "glass",
      new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.5 }),
    );
    expect(isOcclusionCandidate(transparent)).toBe(false);
    const overlay = bigMesh("overlay", new THREE.MeshBasicMaterial({ depthWrite: false }));
    expect(isOcclusionCandidate(overlay)).toBe(false);
    const multi = bigMesh();
    multi.material = [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ] as unknown as THREE.Material;
    expect(isOcclusionCandidate(multi)).toBe(false);

    const vehicle = new THREE.Group();
    vehicle.name = "vehicle-hatchback";
    const carPart = bigMesh("body");
    vehicle.add(carPart);
    expect(isOcclusionCandidate(carPart)).toBe(false);

    const props = new THREE.Group();
    props.name = "props";
    const prop = bigMesh("bench");
    props.add(prop);
    expect(isOcclusionCandidate(prop)).toBe(false);

    const transit = new THREE.Group();
    transit.name = "lisbon-transit";
    const rail = bigMesh("tram-rails");
    transit.add(rail);
    expect(isOcclusionCandidate(rail)).toBe(false);

    expect(isOcclusionCandidate(bigMesh("lisboa-sky"))).toBe(false);
    expect(isOcclusionCandidate(bigMesh("Lisbon pedestrians"))).toBe(false);

    const hidden = bigMesh("hidden");
    hidden.visible = false;
    expect(isOcclusionCandidate(hidden)).toBe(false);
  });
});

describe("software occlusion culler", () => {
  it("hides a mesh after two empty results and shows it when the proxy passes", () => {
    const ctx = setup();
    const { gl, renderer, scene, mesh, culler } = ctx;
    culler.update(scene);
    expect(culler.stats.candidates).toBe(1);
    expect(culler.stats.queries).toBe(1);

    draw(mesh, renderer);
    expect(gl.queries[0]!.begins).toBe(1);
    gl.finish(0);
    culler.update(scene);
    expect(mesh.visible).toBe(true);
    expect(culler.stats.hidden).toBe(0);

    draw(mesh, renderer);
    gl.finish(0);
    culler.update(scene);
    expect(mesh.visible).toBe(false);
    expect(culler.stats.hidden).toBe(1);
    const proxy = scene.children.find((child) => child.name === "occlusion-proxy")!;
    expect(proxy.visible).toBe(true);
    expect(proxy.renderOrder).toBe(5);

    draw(proxy, renderer);
    gl.finish(1);
    culler.update(scene);
    expect(mesh.visible).toBe(true);
    expect(proxy.visible).toBe(false);
    expect(culler.stats.hidden).toBe(0);
    culler.dispose();
  });

  it("does not start a second query while one result is pending", () => {
    const ctx = setup();
    const { gl, renderer, scene, mesh, culler } = ctx;
    culler.update(scene);
    draw(mesh, renderer);
    draw(mesh, renderer);
    expect(gl.queries[0]!.begins).toBe(1);
    gl.finish(1);
    culler.update(scene);
    draw(mesh, renderer);
    expect(gl.queries[0]!.begins).toBe(2);
    culler.dispose();
  });

  it("reveals hidden meshes on a fast camera move and holds them while it lasts", () => {
    const ctx = setup();
    const { gl, renderer, scene, mesh, culler } = ctx;
    hideMesh(ctx);
    expect(mesh.visible).toBe(false);
    const proxy = scene.children.find((child) => child.name === "occlusion-proxy")!;

    culler.update(scene);
    camera.position.set(0, 0, 10);
    camera.rotation.set(0, 0, 0);
    culler.onBeforeRender(camera);
    camera.rotation.set(0, 0.2, 0);
    culler.onBeforeRender(camera);
    expect(mesh.visible).toBe(true);
    expect(proxy.visible).toBe(false);

    // Empty results during the hold do not hide the mesh again.
    for (let round = 0; round < 2; round++) {
      draw(mesh, renderer);
      gl.finish(0);
      culler.update(scene);
    }
    expect(mesh.visible).toBe(true);

    // Once the hold expires, two more empty results hide it again.
    for (let round = 0; round < 6; round++) culler.update(scene);
    for (let round = 0; round < 2; round++) {
      draw(mesh, renderer);
      gl.finish(0);
      culler.update(scene);
    }
    expect(mesh.visible).toBe(false);
    culler.dispose();
  });

  it("releases queries and proxies when a tile detaches", () => {
    const ctx = setup();
    const { gl, scene, group, mesh, culler } = ctx;
    hideMesh(ctx);
    expect(gl.queries[0]!.deleted).toBe(false);
    scene.remove(group);
    culler.releaseDetached(scene);
    expect(gl.queries[0]!.deleted).toBe(true);
    expect(culler.stats.candidates).toBe(0);
    expect(scene.children.some((child) => child.name === "occlusion-proxy")).toBe(false);
    expect(mesh.visible).toBe(true);
    culler.dispose();
  });

  it("releases every query on dispose and stops enrolling afterwards", () => {
    const ctx = setup();
    const { gl, renderer, scene, mesh, culler } = ctx;
    hideMesh(ctx);
    culler.dispose();
    expect(gl.queries[0]!.deleted).toBe(true);
    expect(scene.children.some((child) => child.name === "occlusion-proxy")).toBe(false);
    expect(mesh.visible).toBe(true);
    const queries = gl.queries.length;
    culler.update(scene);
    draw(mesh, renderer);
    expect(gl.queries.length).toBe(queries);
    expect(culler.stats.candidates).toBe(0);
  });

  it("is inert without WebGL2 occlusion query support", () => {
    const scene = new THREE.Scene();
    const mesh = bigMesh();
    scene.add(mesh);
    const culler: SoftwareOcclusionCuller = createSoftwareOcclusionCuller(
      rendererWith({ getContext: () => ({}) }),
    );
    culler.update(scene);
    culler.onBeforeRender(camera);
    expect(culler.stats).toEqual({ candidates: 0, hidden: 0, queries: 0, frames: 0 });
    expect(mesh.visible).toBe(true);
    culler.releaseDetached(scene);
    culler.dispose();
  });
});
