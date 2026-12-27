// Page init script for capture.mjs --gl-trace. Counts WebGL uploads, shader
// work and allocations per animation frame while window.__glTrace.on is set,
// so fenced GPU spikes can be matched to the calls that caused them.
(() => {
  const trace = { on: false, frames: [], current: null, last: -1 };
  window.__glTrace = trace;
  const names = [
    "texImage2D",
    "texSubImage2D",
    "texImage3D",
    "texSubImage3D",
    "texStorage2D",
    "texStorage3D",
    "generateMipmap",
    "bufferData",
    "bufferSubData",
    "compileShader",
    "linkProgram",
    "renderbufferStorage",
    "renderbufferStorageMultisample",
    "readPixels",
    "blitFramebuffer",
  ];
  const bytes = (args) => {
    let total = 0;
    for (const arg of args) if (arg && typeof arg.byteLength === "number") total += arg.byteLength;
    for (const arg of args)
      if (arg && typeof arg.width === "number" && typeof arg.height === "number")
        total += arg.width * arg.height * 4;
    return total;
  };
  for (const proto of [window.WebGL2RenderingContext?.prototype].filter(Boolean)) {
    for (const name of names) {
      const original = proto[name];
      if (typeof original !== "function") continue;
      proto[name] = function (...args) {
        const frame = trace.on ? trace.current : null;
        if (frame) {
          frame[name] = (frame[name] ?? 0) + 1;
          const size = bytes(args);
          if (size) frame.bytes = (frame.bytes ?? 0) + size;
        }
        return original.apply(this, args);
      };
    }
  }
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    raf((time) => {
      if (trace.on && time !== trace.last) {
        trace.last = time;
        trace.current = { t: Math.round(time) };
        trace.frames.push(trace.current);
      }
      callback(time);
    });
})();
