/** Logical texel storage, excluding driver alignment, renderbuffers and MSAA resolves. */
export function textureBytes(width: number, height: number, levels: number, bytesPerTexel: number) {
  let bytes = 0;
  for (let i = 0; i < levels; i++) {
    bytes += width * height * bytesPerTexel;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }
  return bytes;
}

/** QA-only tracker. Observe allocations without synchronous GL state queries. */
export function trackTextureMemory(gl: WebGL2RenderingContext) {
  const sizes = new Map<WebGLTexture, Map<number, number>>();
  const bindings = new Map<number, WebGLTexture | null>();
  let unit = gl.TEXTURE0 as number;
  const { activeTexture, bindTexture, texStorage2D, texImage2D, deleteTexture } = gl;
  const bytes = new Map<number, number>([
    [gl.R8, 1],
    [gl.RED, 1],
    [gl.RG8, 2],
    [gl.RG, 2],
    [gl.R16F, 2],
    [gl.DEPTH_COMPONENT16, 2],
    [gl.RGB, 3],
    [gl.RGB8, 3],
    [gl.SRGB8, 3],
    [gl.RGBA, 4],
    [gl.RGBA8, 4],
    [gl.SRGB8_ALPHA8, 4],
    [gl.R32F, 4],
    [gl.RG16F, 4],
    [gl.DEPTH_COMPONENT24, 4],
    [gl.DEPTH_COMPONENT32F, 4],
    [gl.DEPTH24_STENCIL8, 4],
    [gl.RGBA16F, 8],
    [gl.RG32F, 8],
    [gl.RGBA32F, 16],
  ]);
  const key = (target: number) => unit * 65536 + target;
  function record(
    target: number,
    level: number,
    format: number,
    w: number,
    h: number,
    levels: number,
  ) {
    const cube =
      target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
    const texture = bindings.get(key(cube ? gl.TEXTURE_CUBE_MAP : target));
    if (!texture) return;
    const allocations = sizes.get(texture) ?? new Map<number, number>();
    const faces = target === gl.TEXTURE_CUBE_MAP ? 6 : 1;
    allocations.set(
      target * 64 + level,
      faces * textureBytes(w, h, levels, bytes.get(format) ?? 4),
    );
    sizes.set(texture, allocations);
  }
  gl.activeTexture = function (next) {
    unit = next;
    activeTexture.call(gl, next);
  };
  gl.bindTexture = function (target, texture) {
    bindings.set(key(target), texture);
    bindTexture.call(gl, target, texture);
  };
  gl.texStorage2D = function (target, levels, format, width, height) {
    record(target, 0, format, width, height, levels);
    texStorage2D.call(gl, target, levels, format, width, height);
  };
  gl.texImage2D = function (...args: unknown[]) {
    const [target, level, format, width, height] = args as number[];
    if (args.length >= 9) record(target!, level!, format!, width!, height!, 1);
    else {
      const image = args[5] as { width: number; height: number } | null;
      if (image) record(target!, level!, format!, image.width, image.height, 1);
    }
    Reflect.apply(texImage2D, gl, args);
  };
  gl.deleteTexture = function (texture) {
    if (texture) sizes.delete(texture);
    deleteTexture.call(gl, texture);
  };
  return {
    megabytes() {
      let total = 0;
      for (const allocations of sizes.values())
        for (const size of allocations.values()) total += size;
      return total / 1048576;
    },
    dispose() {
      Object.assign(gl, { activeTexture, bindTexture, texStorage2D, texImage2D, deleteTexture });
      sizes.clear();
      bindings.clear();
    },
  };
}
