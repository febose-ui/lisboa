import * as THREE from "three";

type Point = [number, number, number];

/** Small primitives for the furnished cabin behind the Blender shell. */
export function compactTools(group: THREE.Group) {
  const add = (mat: THREE.Material, geometry: THREE.BufferGeometry, at: Point = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(...at);
    group.add(mesh);
    return mesh;
  };
  const block = (mat: THREE.Material, at: Point, dims: Point) =>
    add(mat, new THREE.BoxGeometry(...dims), at);
  const oval = (mat: THREE.Material, at: Point, radii: Point) => {
    const mesh = add(mat, new THREE.SphereGeometry(1, 16, 8), at);
    mesh.scale.set(...radii);
    return mesh;
  };
  const bead = (mat: THREE.Material, radius: number, path: (u: number) => Point, count = 12) => {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: count + 1 }, (_, i) => new THREE.Vector3(...path(i / count))),
    );
    add(mat, new THREE.TubeGeometry(curve, count, radius, 5, false));
  };
  return { add, block, oval, bead };
}
