import * as THREE from "three";

type Contour = readonly [y: number, width: number, depth: number, z?: number, x?: number];

// Closed elliptical cross-sections give clothes a continuous silhouette through each joint.
export function createContouredGeometry(rings: readonly Contour[], sides = 16) {
  // Build from the bottom up even for limbs authored from shoulder/hip to tip.
  // Descending rings otherwise wind the whole surface inside out.
  if (rings[0]![0] > rings[rings.length - 1]![0]) rings = [...rings].reverse();
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [y, width, depth, z = 0, x = 0] of rings) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      positions.push(x + width * Math.cos(angle), y, z + depth * Math.sin(angle));
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + ((side + 1) % sides);
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const top = (rings.length - 1) * sides;
  for (let side = 1; side < sides - 1; side++) {
    indices.push(0, side, side + 1, top, top + side + 1, top + side);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
