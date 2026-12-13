import { makeCanvasTexture } from "../rendering/texture-factory";
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  type Scene,
} from "three";
import type { Mission, TerrainSampler } from "../contracts";
import type { MissionFrame } from "../gameplay/mission-kit";

function noticeboard() {
  const sign = document.createElement("canvas");
  sign.width = 512;
  sign.height = 340;
  const c = sign.getContext("2d")!;
  c.fillStyle = "#154545";
  c.fillRect(0, 0, 512, 340);
  c.fillStyle = "#efd6a4";
  c.fillRect(12, 12, 488, 316);
  c.fillStyle = "#103d42";
  c.fillRect(18, 18, 476, 304);
  c.fillStyle = "#fff4dd";
  c.font = "bold 44px Georgia";
  c.textAlign = "center";
  c.fillText("AVISOS", 256, 74);
  const papers = ["#f8e6c6", "#f6bd81", "#c6e1d9"];
  for (const [i, paper] of papers.entries()) {
    c.save();
    c.translate(106 + i * 150, 195);
    c.rotate([-0.07, 0.05, -0.03][i]!);
    c.fillStyle = paper;
    c.fillRect(-62, -90, 124, 186);
    c.fillStyle = "#314344";
    c.fillRect(-42, -55, 84, 38);
    for (let n = 0; n < 6; n++) c.fillRect(-42, -4 + 12 * n, n === 5 ? 50 : 84, 5);
    c.fillStyle = "#ad3726";
    c.beginPath();
    c.arc(0, -81, 6, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  const map = makeCanvasTexture({ name: `noticeboard`, role: "color" }, sign);
  const group = new Group();
  const face = new Mesh(
    new BoxGeometry(2.1, 1.4, 0.11),
    new MeshStandardMaterial({ map, roughness: 0.83 }),
  );
  face.position.y = 1.65;
  group.add(face);
  const legs = new InstancedMesh(
    new BoxGeometry(0.1, 2.4, 0.1),
    new MeshStandardMaterial({ color: 0x273b3a }),
    2,
  );
  for (let i = 0; i < 2; i++)
    legs.setMatrixAt(i, new Matrix4().makeTranslation(i ? 0.86 : -0.86, 1.2, -0.08));
  group.add(legs);
  group.rotation.y = 0.35;
  group.name = "praca:noticeboard";
  return group;
}

/** The courier crosses the passenger's view on the outgoing ferry. */
function courierLaunch() {
  const group = new Group();
  group.name = "low-tide:launch";
  const hull = new MeshStandardMaterial({ color: 0xffae22, emissive: 0x381800 });
  const cabin = new MeshStandardMaterial({ color: 0xf2eee3 });
  const glass = new MeshStandardMaterial({ color: 0x294350 });
  const part = (
    material: MeshStandardMaterial,
    w: number,
    h: number,
    d: number,
    y: number,
    z: number,
  ) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), material);
    mesh.position.set(0, y, z);
    group.add(mesh);
    return mesh;
  };
  part(hull, 2.6, 0.9, 6.7, 0.45, 0);
  part(hull, 2.3, 0.82, 1.9, 0.69, -3.65).rotation.x = 0.18;
  part(cabin, 2.45, 0.16, 6.9, 0.97, 0);
  part(glass, 1.84, 0.85, 2.23, 1.47, -0.5);
  part(cabin, 2.04, 0.17, 2.4, 1.97, -0.5);
  part(glass, 0.7, 1, 0.6, 0.81, 3.54);
  part(cabin, 0.045, 1.12, 0.045, 2.42, -0.25);
  part(hull, 0.1, 0.56, 1.15, 2.74, 0.22);
  return group;
}

export function createChapterMarkers(
  scene: Scene,
  terrain: TerrainSampler,
  missions: readonly Mission[],
  story: readonly Mission[],
) {
  const signs = new InstancedMesh(
    new OctahedronGeometry(0.66),
    new MeshBasicMaterial({ toneMapped: false }),
    missions.length,
  );
  const matrix = new Matrix4();
  const cyan = new Color("#69ead7"),
    gold = new Color("#f1bf6d");
  const yellow = new Color("#ffdb3d"),
    blue = new Color("#65c5ff");
  signs.frustumCulled = false;
  signs.name = "job-markers";
  const board = noticeboard();
  let launch: Group | undefined;
  const site = { x: -19, z: 26 };
  scene.add(board, signs);
  let entries: readonly Mission[] = [];
  let elapsed = 0;
  return {
    refresh(available: (id: string) => boolean) {
      entries = missions.filter((m) => available(m.id));
    },
    step(dt: number, frame: MissionFrame, objectiveId: string | undefined) {
      elapsed += dt;
      const p = frame.position;
      let nearest: string | undefined,
        distance = 13;
      const y = terrain.getHeightAt(site.x, site.z);
      const boardDistance = Math.hypot(site.x - p.x, site.z - p.z);
      board.visible = y !== undefined && boardDistance < 115;
      if (board.visible) board.position.set(site.x, y ?? 4, site.z);
      if (!objectiveId && board.visible && boardDistance < distance) {
        nearest = "board";
        distance = boardDistance;
      }
      const contrast = document.documentElement.dataset.accessibleMarkers === "true";
      const t = document.documentElement.dataset.reducedMotion === "true" ? 0 : elapsed;
      signs.count = 0;
      if (!objectiveId)
        for (const m of entries) {
          const { x, z } = m.objectives[0]!.position;
          const d = Math.hypot(x - p.x, z - p.z);
          if (d > 185) continue;
          const ground = terrain.getHeightAt(x, z);
          if (ground === undefined) continue;
          if (d < distance) {
            nearest = m.id;
            distance = d;
          }
          // The local prompt replaces the diamond before it can fill the lens.
          if (d < 5) continue;
          const i = signs.count++;
          matrix
            .makeRotationY(t * 0.95)
            .setPosition(x, ground + 3.1 + 0.18 * Math.sin(t * 2 + i), z);
          const main = story.includes(m);
          if (contrast) matrix.elements[5] = main ? 1.8 : 0.65;
          signs.setMatrixAt(i, matrix);
          signs.setColorAt(i, contrast ? (main ? yellow : blue) : main ? gold : cyan);
        }
      signs.visible = signs.count > 0;
      if (signs.visible) {
        signs.instanceMatrix.needsUpdate = true;
        if (signs.instanceColor) signs.instanceColor.needsUpdate = true;
      }
      const chasing =
        frame.mode === "ferry" &&
        (objectiveId === "yellow-launch" || objectiveId === "south-bank") &&
        p.z < 1800;
      if (chasing) {
        if (!launch) {
          launch = courierLaunch();
          scene.add(launch);
        }
        const separation = Math.min(75, Math.max(14, 32 + (p.z - 700) * 0.046));
        const forwardX = -Math.sin(frame.heading),
          forwardZ = -Math.cos(frame.heading);
        launch.position.set(
          p.x + forwardX * separation + forwardZ * 13,
          0.16 + Math.sin(elapsed * 2) * 0.1,
          p.z + forwardZ * separation - forwardX * 13,
        );
        launch.rotation.set(
          0.05 * Math.cos(elapsed * 2),
          frame.heading,
          0.037 * Math.sin(elapsed * 3),
        );
      }
      if (launch) launch.visible = chasing;
      return nearest;
    },
  };
}
