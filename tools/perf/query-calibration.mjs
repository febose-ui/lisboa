// Test whether sub-frame WebGL timers on the current backend isolate commands.
// This standalone probe cannot affect the game or its measured render path.
import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage();
  const results = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const gl = canvas.getContext("webgl2", { antialias: false });
    if (!gl) return { status: "WebGL2 unavailable" };
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    if (!timer) return { status: "Timer unavailable" };
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    const program = gl.createProgram();
    function attach(type, src) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, "#version 300 es\n" + src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(
      gl.VERTEX_SHADER,
      "void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}",
    );
    attach(
      gl.FRAGMENT_SHADER,
      "precision highp float; out vec4 c; void main(){vec3 x=gl_FragCoord.xyy; for(int i=0;i<32;++i)x=sin(x*1.23+0.3); c=vec4(x,0.2);}",
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    draw();
    const tick = () => new Promise((r) => requestAnimationFrame(r));
    await tick();
    const groups = [];
    for (const flush of [false, true]) {
      const samples = [];
      for (let i = 0; i < 26; i++) {
        const queries = [];
        for (const n of [0, 1, 0, 4, 0]) {
          const query = gl.createQuery();
          gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          for (let j = 0; j < n; j++) draw();
          gl.endQuery(timer.TIME_ELAPSED_EXT);
          if (flush) gl.flush();
          queries.push(query);
        }
        let attempts = 0;
        while (!gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE)) {
          if (++attempts > 120) throw Error("No queries returned");
          await tick();
        }
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT) && i >= 2)
          samples.push(queries.map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6));
        for (const q of queries) gl.deleteQuery(q);
      }
      if (!samples.length) throw Error("No valid GPU samples");
      groups.push({
        flush,
        samples: samples.length,
        medianMs: samples[0].map(
          (_, i) =>
            samples.map((row) => row[i]).sort((a, b) => a - b)[Math.floor(samples.length / 2)],
        ),
      });
    }
    if (gl.getError() !== gl.NO_ERROR) throw Error("Calibration produced a WebGL error");
    return {
      renderer,
      width: canvas.width,
      height: canvas.height,
      drawCounts: [0, 1, 0, 4, 0],
      groups,
    };
  });
  console.log(JSON.stringify({ browser: browser.version(), ...results }, null, 2));
} finally {
  await browser.close();
}
