import type {
  BufferGeometry,
  Material,
  Object3D,
  Scene,
  Texture,
  WebGLRenderer,
  InstancedMesh,
} from "three";

type Resource = BufferGeometry | Texture;
type Entry = { reference: WeakRef<Resource>; owner: string };

export interface OwnerCount {
  /** Uploaded and still part of the scene graph, drawn this frame or not. */
  held: number;
  /** Uploaded, never disposed and no longer in the scene: a cache or a leak. */
  detached: number;
}
export interface ResourceCensus {
  geometries: Record<string, OwnerCount>;
  textures: Record<string, OwnerCount>;
  programs: Record<string, number>;
  detachedGeometries: number;
  detachedTextures: number;
}

/** Groups streamed copies of the same thing, so tile and vehicle numbers do
 * not make every instance its own owner. */
export function ownerOf(object: Object3D): string {
  const path: string[] = [];
  for (let node: Object3D | null = object; node?.parent; node = node.parent)
    if (node.name) path.unshift(node.name.replace(/-?\d+(?:[.,]-?\d+)*/g, "#"));
  return path.slice(0, 3).join("/") || object.type;
}

function texturesOf(material: Material, uniforms?: Record<string, { value: unknown }>) {
  const found = new Set<Texture>();
  const add = (value: unknown) => {
    if ((value as Texture | null)?.isTexture) found.add(value as Texture);
  };
  Object.values(material).forEach(add);
  for (const uniform of Object.values(uniforms ?? {})) add(uniform?.value);
  return found;
}

/** QA-only record of who uploaded each live geometry and texture. The totals
 * in `renderer.info.memory` say that memory grew; this says which owner grew
 * and whether the scene still uses it. */
export class ResourceLedger {
  private readonly geometries = new Map<number, Entry>();
  private readonly textures = new Map<number, Entry>();
  private readonly materials = new WeakMap<Material, Set<Texture>>();
  private readonly programs = new Map<number, string>();
  private readonly owners = new WeakMap<Object3D, string>();
  private world?: Scene;
  private frame = new Map<string, number>();
  private frameDraws = 0;
  private peak = { draws: 0, owners: {} as Record<string, number> };

  constructor(private readonly renderer: WebGLRenderer) {}

  private track(entries: Map<number, Entry>, resource: Resource, owner: string) {
    if (entries.has(resource.id)) return;
    entries.set(resource.id, { reference: new WeakRef(resource), owner });
    const release = () => {
      entries.delete(resource.id);
      (resource as Texture).removeEventListener("dispose", release);
    };
    (resource as Texture).addEventListener("dispose", release);
  }

  private properties(material: Material) {
    return this.renderer.properties.get(material) as {
      uniforms?: Record<string, { value: unknown }>;
      currentProgram?: { id: number };
    };
  }

  private uniforms(material: Material) {
    return this.properties(material).uniforms;
  }

  /** What first drew with a linked program. */
  programOwner(id: number) {
    return this.programs.get(id);
  }

  beginFrame() {
    if (this.frameDraws > this.peak.draws)
      this.peak = { draws: this.frameDraws, owners: Object.fromEntries(this.frame) };
    this.frame.clear();
    this.frameDraws = 0;
  }

  resetPeak() {
    this.frame.clear();
    this.frameDraws = 0;
    this.peak = { draws: 0, owners: {} };
  }

  /** The frame with the most draws since the last reset, by owner. */
  get peakDraws() {
    return this.frameDraws > this.peak.draws
      ? { draws: this.frameDraws, owners: Object.fromEntries(this.frame) }
      : this.peak;
  }

  private owner(object: Object3D) {
    let owner = this.owners.get(object);
    if (!owner) this.owners.set(object, (owner = ownerOf(object)));
    return owner;
  }

  /** Call after a draw, when the renderer has uploaded what it used. */
  drawn(
    geometry: BufferGeometry,
    material: Material,
    object: Object3D,
    scene?: Scene | null,
    pass = "",
  ) {
    const owner = pass + this.owner(object);
    this.frame.set(owner, (this.frame.get(owner) ?? 0) + 1);
    this.frameDraws++;
    // Shadow, probe and full-screen draws come from small or empty scenes.
    if (scene && scene.children.length > (this.world?.children.length ?? 0)) this.world = scene;
    const program = this.properties(material).currentProgram;
    if (program && !this.programs.has(program.id)) this.programs.set(program.id, owner);
    if (!this.geometries.has(geometry.id))
      this.track(this.geometries, geometry, this.owner(object));
    let textures = this.materials.get(material);
    if (!textures) {
      textures = texturesOf(material, this.uniforms(material));
      this.materials.set(material, textures);
    }
    for (const texture of textures)
      this.track(this.textures, texture, texture.name || material.name || this.owner(object));
  }

  census(scene = this.world): ResourceCensus | undefined {
    if (!scene) return;
    const reachable = new Set<Resource>();
    const visit = (material: Material) => {
      for (const texture of texturesOf(material, this.uniforms(material))) reachable.add(texture);
    };
    if (scene.environment) reachable.add(scene.environment);
    scene.traverse((object) => {
      const mesh = object as InstancedMesh;
      if (mesh.geometry) reachable.add(mesh.geometry);
      for (const material of [mesh.material, mesh.customDepthMaterial].flat())
        if (material) visit(material);
    });
    const count = (entries: Map<number, Entry>) => {
      const owners: Record<string, OwnerCount> = {};
      let detached = 0;
      for (const { reference, owner } of entries.values()) {
        const resource = reference.deref();
        const row = (owners[owner] ??= { held: 0, detached: 0 });
        if (resource && reachable.has(resource)) row.held++;
        else {
          row.detached++;
          detached++;
        }
      }
      return { owners, detached };
    };
    const geometries = count(this.geometries);
    const textures = count(this.textures);
    const programs: Record<string, number> = {};
    for (const { name } of this.renderer.info.programs ?? [])
      programs[name || "unnamed"] = (programs[name || "unnamed"] ?? 0) + 1;
    return {
      geometries: geometries.owners,
      textures: textures.owners,
      programs,
      detachedGeometries: geometries.detached,
      detachedTextures: textures.detached,
    };
  }
}
