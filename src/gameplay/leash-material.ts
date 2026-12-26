import {
  DataTexture,
  IcosahedronGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from "three";

// The twelve vertices and twenty face normals of an icosahedron are the
// panel centres of a football. Bake the seams once, including across UV zero.
export function panelTexture() {
  const geo = new IcosahedronGeometry(1);
  const pos = geo.getAttribute("position");
  const panels: Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const v = new Vector3().fromBufferAttribute(pos, i);
    if (!panels.some((p) => p.equals(v))) panels.push(v);
  }
  for (let i = 0; i < pos.count; i += 3) {
    const n = new Vector3();
    for (let j = 0; j < 3; j++) n.add(new Vector3().fromBufferAttribute(pos, i + j));
    panels.push(n.normalize().multiplyScalar(1.025));
  }
  geo.dispose();
  const w = 256,
    h = 128,
    data = new Uint8Array(w * h * 4);
  const dir = new Vector3();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const theta = Math.PI * (1 - (y + 0.5) / h),
        phi = (2 * Math.PI * (x + 0.5)) / w;
      dir.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
      let best = -2,
        second = -2,
        id = 0;
      for (let j = 0; j < panels.length; j++) {
        const dot = dir.dot(panels[j]!);
        if (dot > best) {
          second = best;
          best = dot;
          id = j;
        } else if (dot > second) second = dot;
      }
      const gap = best - second;
      const ink = gap < 0.007 ? 0x152f39 : id < 12 ? 0x104859 : gap < 0.025 ? 0xf57a38 : 0xfff1cf;
      const i = (y * w + x) * 4;
      data[i] = ink >> 16;
      data[i + 1] = ink >> 8;
      data[i + 2] = ink;
      data[i + 3] = 255;
    }
  const map = new DataTexture(data, w, h);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.wrapS = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}
