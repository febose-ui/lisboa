import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  ClampToEdgeWrapping,
  type Texture,
} from "three";
import {
  expectedTextureColorSpace,
  texturePolicyAnisotropy,
  type TextureRole,
} from "./texture-policy";
import { textureBytes } from "./texture-memory";

interface TextureSpec {
  name: string;
  role: TextureRole;
  repeat?: boolean;
  sampling?: "mipmap" | "linear" | "nearest";
  anisotropy?: number;
  /** Optional local asset key. No network request is made by this factory. */
  cachePath?: string;
}
type RecordEntry = { reference: WeakRef<Texture>; spec: TextureSpec };
const live = new Set<RecordEntry>();
const tracked = new WeakMap<Texture, RecordEntry>();
const cleanup = new FinalizationRegistry<RecordEntry>((entry) => live.delete(entry));

function configure<T extends Texture>(texture: T, spec: TextureSpec): T {
  if (!spec.name.trim()) throw Error("Generated texture needs a descriptive name");
  texture.name = spec.name;
  texture.colorSpace = expectedTextureColorSpace(spec.role);
  texture.wrapS = texture.wrapT = spec.repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.generateMipmaps = (spec.sampling ?? "mipmap") === "mipmap";
  texture.magFilter = spec.sampling === "nearest" ? NearestFilter : LinearFilter;
  texture.minFilter = texture.generateMipmaps ? LinearMipmapLinearFilter : texture.magFilter;
  texture.anisotropy = texture.generateMipmaps
    ? Math.min(Math.max(1, spec.anisotropy ?? 16), texturePolicyAnisotropy())
    : 1;
  texture.userData.role = spec.role;
  if (spec.cachePath) texture.userData.cachePath = spec.cachePath;
  const entry = { reference: new WeakRef(texture), spec };
  tracked.set(texture, entry);
  live.add(entry);
  cleanup.register(texture, entry, entry);
  texture.addEventListener("dispose", () => {
    live.delete(entry);
    cleanup.unregister(entry);
  });
  texture.needsUpdate = true;
  return texture;
}

export function makeDataTexture(
  spec: TextureSpec,
  ...args: ConstructorParameters<typeof DataTexture>
) {
  return configure(new DataTexture(...args), spec);
}
export function makeCanvasTexture(spec: TextureSpec, canvas: HTMLCanvasElement) {
  return configure(new CanvasTexture(canvas), spec);
}

/** Immutable WebGL storage requires a dispose on resize, but the
 * texture object and shader bindings are still live. */
export function releaseForResize(texture: Texture) {
  texture.dispose();
  const entry = tracked.get(texture);
  if (entry) {
    live.add(entry);
    cleanup.register(texture, entry, entry);
  }
}
export function refreshTextureSampling() {
  for (const { reference, spec } of live) {
    const texture = reference.deref();
    if (!texture?.generateMipmaps) continue;
    const target = Math.min(Math.max(1, spec.anisotropy ?? 16), texturePolicyAnisotropy());
    if (texture.anisotropy !== target) {
      texture.anisotropy = target;
      texture.needsUpdate = true;
    }
  }
}
/** Logical texel storage. The GL tracker also includes composer targets. */
export function proceduralTextureInventory() {
  const inventory = [];
  for (const { reference, spec } of live) {
    const texture = reference.deref();
    if (!texture) continue;
    const image = texture.image as { width: number; height: number; data?: ArrayBufferView };
    if (!image?.width || !image.height) continue;
    const { width, height } = image;
    const bpp = image.data ? image.data.byteLength / (width * height) : 4;
    const levels = texture.generateMipmaps ? 1 + Math.floor(Math.log2(Math.max(width, height))) : 1;
    inventory.push({
      name: texture.name,
      role: spec.role,
      width,
      height,
      levels,
      anisotropy: texture.anisotropy,
      bytes: textureBytes(width, height, levels, bpp),
    });
  }
  return inventory.sort((a, b) => a.name.localeCompare(b.name));
}
