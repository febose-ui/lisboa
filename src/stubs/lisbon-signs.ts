import {
  DataArrayTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Scene,
} from "three";
import type { Vec2 } from "../contracts";
import type { NameBoard } from "../world/buildings";

const WIDTH = 512;
const HEIGHT = 64;
/** Names that can be on screen at once; the nearest ones win. */
export const SIGN_LAYERS = 256;
/** A board longer than this carries on in its plain colour at both ends. */
const ASPECT = WIDTH / HEIGHT;

const css = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;

/** Painted lettering on a plain board, squeezed so it reads right at `aspect`. */
function paintSign(
  c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  { name, paint, ink }: NameBoard,
  aspect: number,
) {
  const width = HEIGHT * aspect;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = css(paint);
  c.fillRect(0, 0, WIDTH, HEIGHT);
  c.scale(WIDTH / width, 1);
  c.fillStyle = css(ink);
  c.textAlign = "center";
  c.textBaseline = "middle";
  // Serif for the painted timber fronts, plain capitals and sans for the rest.
  const serif = name.length % 3 === 0;
  c.font = `${serif ? "bold" : "600"} 40px ${serif ? "Georgia, serif" : "'Helvetica Neue', Arial, sans-serif"}`;
  const natural = c.measureText(name).width;
  const fit = Math.min(1, (width * 0.92) / Math.max(1, natural));
  c.translate(width / 2, HEIGHT / 2 + 2);
  // Long names are condensed first and only then made smaller.
  c.scale(fit, Math.max(fit, 0.72));
  c.fillText(name, 0, 0);
}

/** Hands out texture layers, reusing the ones nobody asked for this round. */
export function createLayerPool(size: number) {
  const layers = new Map<string, number>();
  const free = Array.from({ length: size }, (_, index) => size - 1 - index);
  let wanted = new Set<string>();
  return {
    /** Layers already painted for these keys are kept; others may be taken over. */
    keep(keys: Iterable<string>) {
      wanted = new Set(keys);
    },
    take(key: string): { layer: number; fresh: boolean } | undefined {
      const known = layers.get(key);
      if (known !== undefined) return { layer: known, fresh: false };
      let layer = free.pop();
      if (layer === undefined)
        for (const [old, used] of layers)
          if (!wanted.has(old)) {
            layers.delete(old);
            layer = used;
            break;
          }
      if (layer === undefined) return undefined;
      layers.set(key, layer);
      return { layer, fresh: true };
    },
  };
}

/** Every name in sight, in one draw call. */
export function createSignBoards(scene: Scene, night: { value: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4 * SIGN_LAYERS);
  const texture = new DataArrayTexture(pixels, WIDTH, HEIGHT, SIGN_LAYERS);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const material = new MeshLambertMaterial();
  material.name = "lisbon:signs";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.signNames = { value: texture };
    shader.uniforms.streetNight = night;
    shader.vertexShader =
      "attribute vec2 signSlot; varying vec3 vSign;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSign = vec3((uv.x - .5) * signSlot.y + .5, 1. - uv.y, signSlot.x);`,
      );
    shader.fragmentShader =
      "uniform highp sampler2DArray signNames; uniform float streetNight; varying vec3 vSign;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          diffuseColor.rgb = texture(signNames, vec3(clamp(vSign.x, .002, .998), vSign.y, floor(vSign.z + .5))).rgb;`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          // Keep the night glow below the bloom threshold so painted lettering stays legible.
          totalEmissiveRadiance += diffuseColor.rgb * (.04 + .28 * streetNight);`,
        );
  };
  const mesh = new InstancedMesh(new PlaneGeometry(), material, SIGN_LAYERS);
  const slots = new InstancedBufferAttribute(new Float32Array(SIGN_LAYERS * 2), 2);
  mesh.geometry.setAttribute("signSlot", slots);
  mesh.name = "Lisbon signs";
  mesh.count = 0;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const pool = createLayerPool(SIGN_LAYERS);
  const matrices = mesh.instanceMatrix.array as Float32Array;
  return {
    show(boards: readonly NameBoard[], focus: Vec2) {
      const near = boards
        .map((board) => {
          const aspect = Math.max(1, Math.round((board.width / board.height) * 2) / 2);
          const shape = Math.min(ASPECT, aspect);
          return {
            board,
            aspect,
            shape,
            key: `${board.name}|${board.paint}|${board.ink}|${shape}`,
            distance: Math.hypot(board.x - focus.x, board.z - focus.z),
          };
        })
        .sort((a, b) => a.distance - b.distance)
        .slice(0, SIGN_LAYERS);
      pool.keep(near.map(({ key }) => key));
      mesh.count = 0;
      for (const { board, aspect, shape, key } of near) {
        const slot = pool.take(key);
        if (!slot) continue;
        if (slot.fresh) {
          paintSign(context, board, shape);
          pixels.set(
            context.getImageData(0, 0, WIDTH, HEIGHT).data,
            slot.layer * WIDTH * HEIGHT * 4,
          );
          texture.addLayerUpdate(slot.layer);
          texture.needsUpdate = true;
        }
        const { x, y, z, nx, nz, width, height } = board;
        const at = mesh.count++;
        matrices.set(
          [nz * width, 0, -nx * width, 0, 0, height, 0, 0, nx, 0, nz, 0, x, y, z, 1],
          at * 16,
        );
        slots.setXY(at, slot.layer, Math.max(1, aspect / ASPECT));
      }
      mesh.instanceMatrix.needsUpdate = slots.needsUpdate = true;
    },
    get count() {
      return mesh.count;
    },
  };
}
