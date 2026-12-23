import { DepthTexture, PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { expect, it, vi } from "vitest";
import { LisbonOcclusion, createLisbonPost } from "./lisbon-post";

it("shares the scene depth and downsamples only occlusion buffers", () => {
  const depth = new DepthTexture(1921, 1081);
  const ao = new LisbonOcclusion(new Scene(), new PerspectiveCamera(), 1, 1, {
    depthTexture: depth,
  });
  ao.setSize(1921, 1081);
  expect(ao.gtaoRenderTarget.width).toBe(961);
  expect(ao.pdRenderTarget.height).toBe(541);
  expect(ao.gtaoMaterial.uniforms.tDepth!.value).toBe(depth);
  expect(ao.pdMaterial.uniforms.tDepth!.value).toBe(depth);
  expect(depth.image.width).toBe(1921);
  ao.dispose();
  depth.dispose();
});

it("renders Fast without allocating a postprocessing pipeline", () => {
  const render = vi.fn();
  const scene = new Scene(),
    camera = new PerspectiveCamera();
  const post = createLisbonPost({ render } as unknown as WebGLRenderer, scene, camera, "fast");
  post.setSize(1280, 720);
  post.render(1);
  expect(render).toHaveBeenCalledWith(scene, camera);
  post.dispose();
});
