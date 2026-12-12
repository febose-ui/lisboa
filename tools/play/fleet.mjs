// Render production meshes in a repeatable, isolated studio. The right view
// uses posed wheels and running lights, without streaming streets or physics.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };
const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const output = process.argv[2] ?? ".cache/play/fleet";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } });
  await page.routeWebSocket("**/*", () => {});
  await page.route("**/fleet-inspection", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><canvas></canvas>',
    }),
  );
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(origin + "/fleet-inspection");
  const report = await page.evaluate(async () => {
    const models = "/src/vehicles/visual.ts";
    const { createVehicleVisual, compactAppearance } = await import(models);
    const { vehicleSpec } = await import("/src/vehicles/specs.ts");
    const { createPlayerRig, applyPlayerPose } = await import("/src/player/rig.ts");
    const { createPedestrianBatch } = await import("/src/ai/peds/batch.ts");
    // Use Vite's exact version of Three to avoid importing a second renderer.
    const source = await (await fetch(models)).text();
    const threeURL = source.match(/from ["']([^"']*\/three\.js[^"']*)["']/u)?.[1];
    if (!threeURL) throw new Error("Missing Vite Three dependency");
    const T = await import(threeURL);
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    renderer.setPixelRatio(2);
    const gl = renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const report = {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "WebGL2",
      scene: "Studio • model-only WebGL statistics",
      vehicles: [],
      poses: [],
      crowd: [],
    };
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(32, 1, 0.04, 90);
    scene.background = new T.Color(0xc8deda);
    const sun = new T.DirectionalLight(0xffe6c6, 2.25),
      fill = new T.DirectionalLight(0xb4e3ff, 1.3);
    sun.position.set(6, 7, -4);
    fill.position.set(-5, 5, 4);
    scene.add(sun, fill, new T.HemisphereLight(0xf1fbff, 0xd4bea1, 2.1));
    const stage = new T.Group();
    scene.add(stage);
    function slab(w, h, d, x, y, z, colour) {
      const object = new T.Mesh(
        new T.BoxGeometry(w, h, d),
        new T.MeshStandardMaterial({ color: colour, roughness: 0.93 }),
      );
      object.position.set(x, y, z);
      stage.add(object);
      return object;
    }
    const floor = slab(90, 0.03, 90, 0, -0.015, 0, 0x89999e);
    const lane = [];
    for (const side of [-1, 1])
      for (let i = -6; i <= 6; i++)
        lane.push(slab(0.1, 0.005, 2.5, side * 1.95, 0.002, i * 5, 0xf6e8cd));
    const shade = document.createElement("canvas");
    shade.width = shade.height = 128;
    const ink = shade.getContext("2d");
    const fade = ink.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, "#000d");
    fade.addColorStop(0.55, "#0008");
    fade.addColorStop(1, "#0000");
    ink.fillStyle = fade;
    ink.fillRect(0, 0, 128, 128);
    const shadow = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({
        map: new T.CanvasTexture(shade),
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.008;
    stage.add(shadow);
    const canvas = document.querySelector("canvas");
    const sheet = canvas.getContext("2d");
    function reset(title, width, height) {
      canvas.width = width;
      canvas.height = height;
      sheet.fillStyle = "#113236";
      sheet.fillRect(0, 0, width, height);
      sheet.fillStyle = "#f5e1b5";
      sheet.font = "bold 25px Georgia";
      sheet.fillText(title, 18, 35);
    }
    function frame(column, row, label, w, h, look, eye) {
      const x = column * w + 5,
        y = 52 + row * (h + 33);
      sheet.fillStyle = "#f4eee3";
      sheet.font = "600 15px system-ui";
      sheet.fillText(label, x + 5, y + h + 20);
      const aspect = (w - 10) / h;
      renderer.setSize(w - 10, h, false);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.position.set(...eye);
      camera.lookAt(...look);
      stage.visible = false;
      renderer.render(scene, camera);
      const metrics = {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
      stage.visible = true;
      renderer.render(scene, camera);
      sheet.drawImage(renderer.domElement, x, y, w - 10, h);
      return metrics;
    }
    function jpg() {
      return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    }
    const sedanId = Array.from({ length: 64 }, (_, i) => "traffic-" + i).find(
      (id) => compactAppearance(id).sedan,
    );
    const types = [
      ["hatchback", "Compact"],
      ["hatchback", "Saloon · 1980s"],
      ["taxi", "Taxi"],
      ["police", "Patrol"],
      ["motorbike", "Delivery scooter"],
      ["tuktuk", "Tuk-tuk"],
      ["van", "Panel van"],
      ["bus", "City bus"],
    ];
    reset("LISBOA   /   Fleet     ·     front and chase views", 1440, 1016);
    for (const [index, [type, label]] of types.entries()) {
      const options = {
        driver: true,
        appearanceId: index === 1 ? sedanId : undefined,
        rider: { jacket: 0x9b443a, helmet: 0xf8e2a4 },
        cargo: true,
      };
      const visual = createVehicleVisual(type, options);
      const spec = vehicleSpec(type);
      const wheels = visual.wheels;
      visual.group.position.y = wheels[0].radius - wheels[0].pivot.position.y;
      scene.add(visual.group);
      const { x: hw, z: hl } = spec.halfExtents;
      const c = (index % 2) * 2,
        r = Math.floor(index / 2);
      const height =
        type === "bus"
          ? 1.5
          : type === "van"
            ? 1.15
            : type === "motorbike" || type === "tuktuk"
              ? 1
              : 0.77;
      const distance = Math.max(hl * 2.45 + hw * 1.72, height * 5.13);
      floor.material.color.setHex(0x89999e);
      lane.forEach((m) => (m.visible = false));
      shadow.scale.set(hw * 3.1, hl * 2.9, 1);
      visual.setLights(0);
      visual.setBeacon?.(0.1);
      const front = frame(
        c,
        r,
        label,
        360,
        206,
        [0, height, 0],
        [0.74 * distance, height + 0.23 * distance, -0.7 * distance],
      );
      floor.material.color.setHex(0x586165);
      lane.forEach((m) => (m.visible = true));
      visual.setLights(0.75, true);
      visual.setBeacon?.(0.2);
      for (const wheel of wheels) wheel.spin.rotation.x = -1.24;
      const rear = frame(
        c + 1,
        r,
        "Chase   /   lamps",
        360,
        206,
        [0, height, 0],
        [-0.34 * distance, height + 0.255 * distance, 0.96 * distance],
      );
      report.vehicles.push({
        type,
        label,
        sedan: visual.sedan,
        wheels: wheels.length,
        front,
        rear,
      });
      scene.remove(visual.group);
      visual.dispose();
    }
    const fleet = jpg();
    const clips = [
      "idle",
      "walk",
      "run",
      "jump",
      "fall",
      "land",
      "climb",
      "slide",
      "cover",
      "punch",
      "knockdown",
    ];
    reset("LISBOA   /   Player and street poses", 1320, 871);
    floor.material.color.setHex(0x89999e);
    lane.forEach((m) => (m.visible = false));
    shadow.scale.set(1.35, 1.83, 1);
    const rig = createPlayerRig();
    scene.add(rig.group);
    for (const [i, clip] of clips.entries()) {
      const phase = ["jump", "punch"].includes(clip) ? 0.45 : 0.24;
      applyPlayerPose(rig, {
        clip,
        previous: "idle",
        blend: 1,
        phase,
        speedScale: 1,
        lean: 0,
        elapsed: clip === "punch" ? 0.22 : clip === "land" ? 0.05 : 0.42,
        impactSide: 1,
      });
      const fallen = clip === "knockdown";
      const metrics = frame(
        i % 6,
        Math.floor(i / 6),
        "Player   /   " + clip,
        220,
        238,
        fallen ? [0.25, 0.56, 0] : [0, 0.93, 0],
        fallen ? [1.35, 2.3, -4.3] : [i % 3 === 0 ? 1.12 : 2.33, 1.27, i % 3 === 0 ? -3.93 : -3.33],
      );
      report.poses.push({ clip, ...metrics });
    }
    scene.remove(rig.group);
    rig.dispose();
    const seat = slab(0.66, 0.42, 0.55, 0, 0.21, 0.03, 0x92755c);
    for (const [i, pose] of ["idle", "walk", "run", "sit", "talk", "photo", "stumble"].entries()) {
      const speed = pose === "walk" ? 1.55 : pose === "run" ? 4 : 0;
      const agent = {
        state: {
          id: "local-" + i,
          position: { x: 0, y: 0, z: 0 },
          heading: pose === "talk" || pose === "photo" ? -0.74 : 0,
          velocity: { x: 0, z: -speed },
          activity: pose === "stumble" ? "stumble" : speed ? "walk" : "idle",
        },
        pose: { sit: 0, talk: 0, photo: 0, [pose]: 1 },
      };
      const batch = createPedestrianBatch({ agents: () => [agent] }, { capacity: 1 });
      seat.visible = pose === "sit";
      scene.add(batch.object3D);
      for (let n = 0; n < 45; n++) batch.update(undefined, 1 / 60);
      const metrics = frame(
        (i + 11) % 6,
        Math.floor((i + 11) / 6),
        "Crowd   /   " + pose,
        220,
        238,
        [0, 0.92, 0],
        [pose === "sit" ? 3 : 1.55, 1.22, pose === "sit" ? -2.95 : -3.93],
      );
      report.crowd.push({ pose, ...metrics });
      scene.remove(batch.object3D);
      batch.dispose();
    }
    const poses = jpg();
    reset("LISBOA   /   Taking a photo", 1350, 545);
    for (const [index, photo] of [0.35, 1, 1].entries()) {
      const batch = createPedestrianBatch(
        {
          agents: () => [
            {
              state: {
                id: "visitor",
                position: { x: 0, y: 0, z: 0 },
                heading: 0,
                velocity: { x: 0, z: 0 },
                activity: "idle",
              },
              pose: { sit: 0, talk: 0, photo },
            },
          ],
        },
        { capacity: 1 },
      );
      batch.update(undefined, 1 / 60);
      scene.add(batch.object3D);
      const eye = [
        [0.75, 1.35, -1.45],
        [0.42, 1.46, -1.38],
        [1.24, 1.72, 0.39],
      ][index];
      frame(index, 0, ["Raise", "Frame", "Screen"][index], 450, 450, [0, 1.36, -0.17], eye);
      scene.remove(batch.object3D);
      batch.dispose();
    }
    const photo = jpg();
    renderer.dispose();
    return { fleet, poses, photo, report };
  });
  assert.deepEqual(errors, []);
  assert.equal(report.report.vehicles.length, 8);
  assert.ok(report.report.vehicles[1].sedan);
  assert.ok(report.report.vehicles[1].front.calls <= report.report.vehicles[0].front.calls);
  for (const sample of [...report.report.poses, ...report.report.crowd])
    assert.equal(sample.calls, 1);
  for (const name of ["fleet", "poses", "photo"])
    await writeFile(join(output, name + ".jpg"), Buffer.from(report[name], "base64"));
  await writeFile(
    join(output, "fleet.json"),
    JSON.stringify({ ...report.report, errors }, null, 2) + "\n",
  );
  console.log(report.report.renderer, report.report.vehicles);
} finally {
  await browser.close();
}
