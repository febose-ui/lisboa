import * as THREE from "three";

export type TextureRole = "color" | "data" | "normal" | "roughness" | "ao" | "emissive" | "mask";

export function expectedTextureColorSpace(role: TextureRole) {
  return role === "color" || role === "emissive" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
}

let configuredAnisotropy = 16;

/** Central texture-detail cap chosen by the active graphics preset. */
export function configureTexturePolicy(options: { anisotropy?: number }) {
  if (options.anisotropy !== undefined && Number.isFinite(options.anisotropy))
    configuredAnisotropy = Math.max(1, Math.min(16, Math.floor(options.anisotropy)));
}

export function texturePolicyAnisotropy() {
  return configuredAnisotropy;
}

export function applyTexturePolicy(
  texture: THREE.Texture,
  role: TextureRole,
  anisotropy: number,
  repeat = true,
) {
  texture.colorSpace = expectedTextureColorSpace(role);
  texture.anisotropy = Math.min(configuredAnisotropy, Math.max(1, Math.floor(anisotropy)));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export interface TexturePolicyIssue {
  readonly name: string;
  readonly role: TextureRole;
  readonly expected: string;
  readonly actual: string;
}

export function inspectTexturePolicy(
  texture: THREE.Texture,
  role: TextureRole,
): TexturePolicyIssue[] {
  const expected = expectedTextureColorSpace(role);
  const issues: TexturePolicyIssue[] = [];
  if (texture.colorSpace !== expected)
    issues.push({ name: texture.name || texture.uuid, role, expected, actual: texture.colorSpace });
  if (!texture.generateMipmaps && texture.minFilter === THREE.LinearMipmapLinearFilter)
    issues.push({
      name: texture.name || texture.uuid,
      role,
      expected: "generated mipmaps",
      actual: "mipmapped filter without generated mipmaps",
    });
  return issues;
}

export type MaterialTextureSlot =
  | "map"
  | "emissiveMap"
  | "normalMap"
  | "roughnessMap"
  | "metalnessMap"
  | "aoMap"
  | "alphaMap"
  | "bumpMap"
  | "displacementMap"
  | "lightMap"
  | "specularMap"
  | "specularColorMap"
  | "specularIntensityMap"
  | "clearcoatMap"
  | "clearcoatNormalMap"
  | "clearcoatRoughnessMap"
  | "sheenColorMap"
  | "sheenRoughnessMap"
  | "transmissionMap"
  | "thicknessMap"
  | "iridescenceMap"
  | "iridescenceThicknessMap"
  | "matcap";

const SLOT_ROLES: Readonly<Record<MaterialTextureSlot, TextureRole>> = {
  map: "color",
  emissiveMap: "emissive",
  normalMap: "normal",
  roughnessMap: "roughness",
  metalnessMap: "data",
  aoMap: "ao",
  alphaMap: "mask",
  bumpMap: "data",
  displacementMap: "data",
  lightMap: "data",
  specularMap: "data",
  specularColorMap: "color",
  specularIntensityMap: "data",
  clearcoatMap: "data",
  clearcoatNormalMap: "normal",
  clearcoatRoughnessMap: "roughness",
  sheenColorMap: "color",
  sheenRoughnessMap: "roughness",
  transmissionMap: "data",
  thicknessMap: "data",
  iridescenceMap: "data",
  iridescenceThicknessMap: "data",
  matcap: "color",
};

export interface SceneTextureIssue extends TexturePolicyIssue {
  readonly object: string;
  readonly slot: MaterialTextureSlot;
}

function materialsOf(value: unknown): THREE.Material[] {
  if (!value) return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value as THREE.Material];
}

/** Walk a scene and validate the colour-space/mipmap contract on material texture slots. */
export function inspectSceneTexturePolicy(root: THREE.Object3D): SceneTextureIssue[] {
  const issues: SceneTextureIssue[] = [];
  const seen = new Set<string>();
  root.traverse((object) => {
    const mesh = object as THREE.Object3D & { material?: unknown };
    for (const material of materialsOf(mesh.material)) {
      for (const [slot, role] of Object.entries(SLOT_ROLES) as [
        MaterialTextureSlot,
        TextureRole,
      ][]) {
        const texture = (material as unknown as Record<string, unknown>)[slot];
        if (!(texture instanceof THREE.Texture)) continue;
        const key = `${material.uuid}:${slot}:${texture.uuid}`;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const issue of inspectTexturePolicy(texture, role)) {
          issues.push({ ...issue, object: object.name || object.type, slot });
        }
      }
    }
  });
  return issues;
}
