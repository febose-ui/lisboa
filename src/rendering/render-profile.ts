import { trackTextureMemory } from "./texture-memory";
import { ResourceLedger } from "./resource-ledger";
import type { Camera, WebGLRenderer, DirectionalLight } from "three";
import type { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { GpuTimer } from "./gpu-timer";
import { FencedTimer, readbackFence, type FenceDevice } from "./fenced-timer";

import { CpuProfile, type CpuStage } from "./cpu-profile";
const profiles = new WeakMap<WebGLRenderer, RenderProfile>();
export function renderProfile(renderer: WebGLRenderer) {
  return profiles.get(renderer);
}

export class RenderProfile {
  readonly cpuProfile = new CpuProfile(() => this.resources.resetPeak());
  readonly gpu: GpuTimer;
  readonly resources: ResourceLedger;
  /** Serialised timing for backends with inclusive queries; active only on request. */
  readonly fenced: FencedTimer;
  private fencedFrames = 0;
  // The frame interval passed to adapt() describes the preceding render.
  private previousFenced = false;
  get profilingStall() {
    return this.previousFenced || this.fencedFrames > 0;
  }
  private fencedDone?: () => void;
  private readonly textures: ReturnType<typeof trackTextureMemory>;
  private readonly cpu = { simulation: 0, streaming: 0, animation: 0, submit: 0, telemetry: 0 };
  private started = 0;
  private frame = 0;
  private inScene = false;
  private readonly shadowNames = new Map<Camera, string>();
  private readonly restore: () => void;

  constructor(renderer: WebGLRenderer, fence?: FenceDevice) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.textures = trackTextureMemory(gl);
    this.gpu = new GpuTimer(gl);
    this.resources = new ResourceLedger(renderer);
    this.fenced = new FencedTimer(fence ?? readbackFence(gl));
    profiles.set(renderer, this);
    const draw = renderer.renderBufferDirect;
    const shadows = renderer.shadowMap.render;
    {
      renderer.shadowMap.render = (lights, scene, camera) => {
        this.shadowNames.clear();
        for (const light of lights as DirectionalLight[])
          if (light.shadow)
            this.shadowNames.set(light.shadow.camera, `shadow${this.shadowNames.size}`);
        shadows.call(renderer.shadowMap, lights, scene, camera);
        if (this.inScene) this.timer.switchTo("opaque");
      };
      renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
        if (this.inScene)
          this.timer.switchTo(
            this.shadowNames.get(camera) ??
              (material.transparent ||
              ("transmission" in material && Number(material.transmission) > 0)
                ? "transparent"
                : "opaque"),
          );
        draw.call(renderer, camera, scene, geometry, material, object, group);
        this.resources.drawn(
          geometry,
          material,
          object,
          scene,
          this.shadowNames.has(camera) ? "shadow " : "",
        );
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
  private get timer(): GpuTimer | FencedTimer {
    return this.fencedFrames > 0 ? this.fenced : this.gpu;
  }
  /** Time the next frames with fences; resolves with the fenced snapshot. */
  measureFenced(frames: number) {
    this.fenced.reset();
    this.fencedFrames = Math.max(1, Math.floor(frames));
    return new Promise<ReturnType<FencedTimer["snapshot"]>>((resolve) => {
      this.fencedDone = () => resolve(this.fenced.snapshot());
    });
  }
  start() {
    this.resources.beginFrame();
    this.started = performance.now();
  }
  mark(stage: CpuStage) {
    const now = performance.now();
    this.cpu[stage] = now - this.started;
    this.started = now;
    if (stage === "telemetry") this.cpuProfile.record(this.cpu);
  }
  begin() {
    this.inScene = true;
    this.previousFenced = this.fencedFrames > 0;
    if (this.previousFenced) this.fenced.beginFrame();
    // A prime cadence samples all phases of the shadow update cycle.
    else this.gpu.beginFrame(++this.frame % 5 === 0);
    this.timer.switchTo("opaque");
  }
  auxiliary(name?: string) {
    this.inScene = !name;
    this.timer.switchTo(name ?? "opaque");
  }
  pass<T extends Pass>(name: string, pass: T): T {
    const original = pass.render;
    pass.render = (...args: Parameters<Pass["render"]>) => {
      this.inScene = false;
      this.timer.switchTo(name);
      original.apply(pass, args);
    };
    return pass;
  }
  end() {
    this.inScene = false;
    if (this.fencedFrames > 0) {
      this.fenced.endFrame();
      if (--this.fencedFrames === 0) {
        this.fencedDone?.();
        this.fencedDone = undefined;
      }
    } else this.gpu.endFrame();
  }
  frameWork() {
    return { ...this.cpu };
  }
  snapshot() {
    return {
      textureMB: this.textures.megabytes(),
      cpuMs: this.frameWork(),
      gpu: this.gpu.snapshot(),
      gpuFenced: this.fenced.snapshot(),
      resources: this.resources.census(),
      peakDraws: this.resources.peakDraws,
    };
  }
  dispose() {
    this.restore();
  }
}
