import * as THREE from "three";

export type TextureRole = "color" | "data" | "normal" | "roughness" | "ao" | "emissive" | "mask";

export function expectedTextureColorSpace(role: TextureRole) {
  return role === "color" || role === "emissive" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
}

export function applyTexturePolicy(
  texture: THREE.Texture,
  role: TextureRole,
  anisotropy: number,
  repeat = true,
) {
  texture.colorSpace = expectedTextureColorSpace(role);
  texture.anisotropy = Math.max(1, Math.floor(anisotropy));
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
