import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import { createPlayer, createVehicleSystem } from "./stubs/actors";
import { createEventBus, createGameClock } from "./stubs/core";
import { createStubScene } from "./stubs/scene";
import { createChunkStreamer } from "./stubs/world";
import "./style.css";

async function boot() {
  const game = document.querySelector<HTMLElement>("#game");
  const controls = document.querySelector<HTMLElement>("#controls");
  const time = document.querySelector<HTMLElement>("#time");
  const loading = document.querySelector<HTMLElement>("#loading");
  if (!game || !controls || !time || !loading) throw new Error("Missing game shell");

  await RAPIER.init();
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const ground = RAPIER.ColliderDesc.cuboid(125, 0.5, 125).setTranslation(125, -0.5, 125);
  physics.createCollider(ground);
  const playerBody = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  physics.createCollider(RAPIER.ColliderDesc.capsule(0.52, 0.31), playerBody);

  const events = createEventBus();
  const clock = createGameClock(events);
  const streamer = createChunkStreamer(events);
  const player = createPlayer(events, { x: 118, y: 0, z: 113 }, -Math.PI / 2);
  const vehicle = createVehicleSystem(events).spawn({
    id: "prototype-car",
    type: "hatchback",
    position: { x: 120, y: 0, z: 111 },
    heading: -Math.PI / 2,
  });

  await streamer.update(player.state.position);
  const { scene, renderer, camera, player: playerMesh, car } = createStubScene();
  game.prepend(renderer.domElement);
  const resize = () => {
    camera.aspect = game.clientWidth / Math.max(1, game.clientHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(game.clientWidth, game.clientHeight, false);
  };
  window.addEventListener("resize", resize);
  resize();

  const keys = new Set<string>();
  const pressed = (code: string) => Number(keys.has(code));
  window.addEventListener("keydown", (event) => {
    keys.add(event.code);
    if (event.code !== "KeyE" || event.repeat) return;
    if (vehicle.state.driverId) {
      const exit = vehicle.exit("player");
      if (exit) player.teleport(exit, vehicle.state.heading);
      controls.textContent = "WASD walk · Shift run · E enter car";
      return;
    }
    const p = player.state.position;
    const v = vehicle.state.position;
    if (Math.hypot(p.x - v.x, p.z - v.z) > 4) return;
    if (vehicle.enter("player")) controls.textContent = "WASD drive · Space brake · E exit";
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  const target = new Vector3();
  const cameraPosition = new Vector3();
  let elapsed = performance.now();
  let accumulator = 0;
  let frames = 0;
  const step = 1 / 60;

  function frame(now: number) {
    const frameSeconds = Math.min((now - elapsed) / 1000, 0.1);
    elapsed = now;
    accumulator += frameSeconds;
    const driving = vehicle.state.driverId === "player";
    const steer = pressed("KeyD") - pressed("KeyA");
    const forward = pressed("KeyW") - pressed("KeyS");
    vehicle.setInputs({
      throttle: driving ? forward : 0,
      steering: steer,
      brake: 0,
      handbrake: keys.has("Space"),
      horn: false,
    });
    player.setInputs({
      forward: driving ? 0 : forward,
      right: 0,
      lookX: driving ? 0 : steer * 1.8 * step,
      lookY: 0,
      sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
      jump: false,
      interact: false,
    });
    while (accumulator >= step) {
      vehicle.step(step);
      player.step(step);
      const { x, y, z } = player.state.position;
      playerBody.setNextKinematicTranslation({ x, y: y + 0.83, z });
      physics.step();
      clock.tick(step);
      accumulator -= step;
    }

    const actor = driving ? vehicle.state : player.state;
    void streamer.update(actor.position);
    playerMesh.visible = !driving;
    const body = playerBody.translation();
    playerMesh.position.set(body.x, body.y, body.z);
    const v = vehicle.state.position;
    car.position.set(v.x, v.y, v.z);
    car.rotation.y = vehicle.state.heading;
    const p = actor.position;
    target.set(p.x - Math.sin(actor.heading) * 2, p.y + 1.4, p.z - Math.cos(actor.heading) * 2);
    cameraPosition.set(
      p.x + Math.sin(actor.heading) * 8,
      p.y + 5.2,
      p.z + Math.cos(actor.heading) * 8,
    );
    if (frames === 0) camera.position.copy(cameraPosition);
    else camera.position.lerp(cameraPosition, 1 - Math.exp(-6 * frameSeconds));
    camera.lookAt(target);
    const minutes = Math.floor(clock.state.timeOfDay * 60);
    time!.textContent = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    renderer.render(scene, camera);
    game!.dataset.frame = String(++frames);
    game!.dataset.mode = driving ? "vehicle" : "on-foot";
    game!.dataset.position = `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
  }

  loading.hidden = true;
  game.dataset.state = "ready";
  renderer.setAnimationLoop(frame);
}

void boot().catch((error: unknown) => {
  const loading = document.querySelector("#loading");
  if (loading) loading.textContent = "The game could not start. Check the browser console.";
  console.error(error);
});
