import { trackTextureMemory } from "./texture-memory";
import type { Camera, WebGLRenderer, DirectionalLight } from "three";
import type { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { GpuTimer } from "./gpu-timer";

import { CpuProfile, type CpuStage } from "./cpu-profile";
const profiles = new WeakMap<WebGLRenderer, RenderProfile>();
export function renderProfile(renderer: WebGLRenderer) {
  return profiles.get(renderer);
}

export class RenderProfile {
  readonly cpuProfile = new CpuProfile();
  readonly gpu: GpuTimer;
  private readonly textures: ReturnType<typeof trackTextureMemory>;
  private readonly cpu = { simulation: 0, streaming: 0, animation: 0, submit: 0, telemetry: 0 };
  private started = 0;
  private frame = 0;
  private inScene = false;
  private readonly shadowNames = new Map<Camera, string>();
  private readonly restore: () => void;

  constructor(renderer: WebGLRenderer) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.textures = trackTextureMemory(gl);
    this.gpu = new GpuTimer(gl);
    profiles.set(renderer, this);
    const draw = renderer.renderBufferDirect;
    const shadows = renderer.shadowMap.render;
    if (this.gpu.supported) {
      renderer.shadowMap.render = (lights, scene, camera) => {
        this.shadowNames.clear();
        for (const light of lights as DirectionalLight[])
          if (light.shadow)
            this.shadowNames.set(light.shadow.camera, `shadow${this.shadowNames.size}`);
        shadows.call(renderer.shadowMap, lights, scene, camera);
        if (this.inScene) this.gpu.switchTo("opaque");
      };
      renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
        if (this.inScene)
          this.gpu.switchTo(
            this.shadowNames.get(camera) ??
              (material.transparent ||
              ("transmission" in material && Number(material.transmission) > 0)
                ? "transparent"
                : "opaque"),
          );
        draw.call(renderer, camera, scene, geometry, material, object, group);
      };
    }
    this.restore = () => {
      renderer.shadowMap.render = shadows;
      renderer.renderBufferDirect = draw;
      this.textures.dispose();
      this.gpu.dispose();
      profiles.delete(renderer);
    };
  }
  start() {
    this.started = performance.now();
  }
  mark(stage: CpuStage) {
    const now = performance.now();
    this.cpu[stage] = now - this.started;
    this.started = now;
    if (stage === "telemetry") this.cpuProfile.record(this.cpu);
  }
  begin() {
    // A prime cadence samples all phases of the shadow update cycle.
    this.gpu.beginFrame(++this.frame % 5 === 0);
    this.inScene = true;
    this.gpu.switchTo("opaque");
  }
  auxiliary(name?: string) {
    this.inScene = !name;
    this.gpu.switchTo(name ?? "opaque");
  }
  pass<T extends Pass>(name: string, pass: T): T {
    if (!this.gpu.supported) return pass;
    const original = pass.render;
    pass.render = (...args: Parameters<Pass["render"]>) => {
      this.inScene = false;
      this.gpu.switchTo(name);
      original.apply(pass, args);
    };
    return pass;
  }
  end() {
    this.inScene = false;
    this.gpu.endFrame();
  }
  snapshot() {
    return {
      textureMB: this.textures.megabytes(),
      cpuMs: { ...this.cpu },
      gpu: this.gpu.snapshot(),
    };
  }
  dispose() {
    this.restore();
  }
}
