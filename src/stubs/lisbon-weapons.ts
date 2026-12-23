import {
  AdditiveBlending,
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import type { PlayerController, TerrainSampler, Vec3 } from "../contracts";
import type { ThirdPersonCamera } from "../player/camera";
import type { PlayerRig } from "../player/rig";
import { t } from "../ui/i18n";
import { subscribePreferences } from "../ui/preferences";
import {
  WEAPONS,
  createWeaponSystem,
  type WeaponId,
  type WeaponShot,
  type WeaponState,
  type WeaponSystem,
} from "../weapons/state";

export interface LisbonWeaponsOptions {
  readonly camera: PerspectiveCamera;
  readonly player: PlayerController;
  readonly terrain?: TerrainSampler;
  readonly rig?: Pick<PlayerRig, "parts">;
  readonly chase?: ThirdPersonCamera;
  readonly obstacleProbe?: (
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
  ) => number | undefined;
  readonly audio?: { gunshot(position: Vec3, kind: WeaponId): void };
  readonly onCrime?: () => void;
  readonly game: HTMLElement;
}

export interface WeaponStats {
  readonly shots: number;
  readonly flashes: number;
  readonly tracers: number;
  readonly impacts: number;
  readonly sparks: number;
  readonly dust: number;
  readonly hazards: number;
}

export interface WeaponLastShot {
  readonly weapon: WeaponId;
  readonly hit: boolean;
  readonly distance: number;
}

export interface LisbonWeapons {
  readonly state: WeaponState;
  readonly hazards: readonly Vec3[];
  readonly stats: WeaponStats;
  readonly lastShot: WeaponLastShot | undefined;
  update(deltaSeconds: number, active: boolean): void;
  draw(): boolean;
  stow(): boolean;
  toggleDraw(): boolean;
  aim(value: boolean): void;
  fire(): boolean;
  reload(): boolean;
  select(id: WeaponId): boolean;
  next(): WeaponId;
  refill(): void;
  dispose(): void;
}

interface ModelMaterials {
  readonly body: MeshStandardMaterial;
  readonly accent: MeshStandardMaterial;
  readonly dark: MeshStandardMaterial;
  readonly grip: MeshStandardMaterial;
  readonly glow: MeshBasicMaterial;
  readonly flashBrisa: MeshBasicMaterial;
  readonly flashNortada: MeshBasicMaterial;
}

interface WeaponModel {
  readonly id: WeaponId;
  readonly group: Group;
  readonly muzzle: Object3D;
  readonly flash: Group;
  readonly flashMaterial: MeshBasicMaterial;
}

interface Tracer {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface Spark {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  readonly velocity: Vector3;
  life: number;
  maxLife: number;
}

interface Dust {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  readonly velocity: Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface HazardPulse {
  readonly position: Vec3;
  remaining: number;
}

const FLASH_SECONDS = 0.06;
const TRACER_SECONDS = 0.09;
const HAZARD_SECONDS = 0.6;

function createMuzzleFlash(material: MeshBasicMaterial, geometries: BufferGeometry[]): Group {
  const group = new Group();
  group.visible = false;
  const coneGeometry = new ConeGeometry(0.075, 0.26, 6);
  geometries.push(coneGeometry);
  const cone = new Mesh(coneGeometry, material);
  cone.rotation.x = -Math.PI / 2;
  cone.position.z = -0.13;
  const coreGeometry = new SphereGeometry(0.05, 6, 4);
  geometries.push(coreGeometry);
  const core = new Mesh(coreGeometry, material);
  core.position.z = -0.02;
  group.add(cone, core);
  return group;
}

function buildBrisa(materials: ModelMaterials, geometries: BufferGeometry[]): WeaponModel {
  const group = new Group();
  group.name = "Brisa P-9";
  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new BoxGeometry(0.07, 0.11, 0.34), materials.body, 0, 0.02, -0.08);
  add(new BoxGeometry(0.045, 0.025, 0.26), materials.dark, 0, 0.085, -0.1);
  const barrel = add(new CylinderGeometry(0.022, 0.024, 0.24, 8), materials.dark, 0, 0.04, -0.34);
  barrel.rotation.x = Math.PI / 2;
  const ring = add(new CylinderGeometry(0.034, 0.034, 0.045, 8), materials.accent, 0, 0.04, -0.46);
  ring.rotation.x = Math.PI / 2;
  const grip = add(new BoxGeometry(0.06, 0.17, 0.08), materials.grip, 0, -0.1, 0.03);
  grip.rotation.x = -0.22;
  add(new BoxGeometry(0.03, 0.03, 0.1), materials.dark, 0, -0.05, -0.06);
  add(new BoxGeometry(0.075, 0.055, 0.09), materials.glow, 0, 0.02, 0.09);
  add(new BoxGeometry(0.02, 0.03, 0.02), materials.glow, 0, 0.11, -0.2);
  add(new BoxGeometry(0.02, 0.03, 0.02), materials.glow, 0, 0.11, 0.02);
  const muzzle = new Object3D();
  muzzle.position.set(0, 0.04, -0.5);
  group.add(muzzle);
  const flash = createMuzzleFlash(materials.flashBrisa, geometries);
  muzzle.add(flash);
  return { id: "brisa", group, muzzle, flash, flashMaterial: materials.flashBrisa };
}

function buildNortada(materials: ModelMaterials, geometries: BufferGeometry[]): WeaponModel {
  const group = new Group();
  group.name = "Nortada C-4";
  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new BoxGeometry(0.075, 0.13, 0.5), materials.body, 0, 0.02, -0.12);
  const barrel = add(new CylinderGeometry(0.026, 0.028, 0.36, 8), materials.dark, 0, 0.05, -0.5);
  barrel.rotation.x = Math.PI / 2;
  const ring = add(new CylinderGeometry(0.038, 0.038, 0.05, 8), materials.accent, 0, 0.05, -0.68);
  ring.rotation.x = Math.PI / 2;
  const stock = add(new BoxGeometry(0.06, 0.1, 0.24), materials.grip, 0, 0, 0.24);
  stock.rotation.x = 0.08;
  const magazine = add(new BoxGeometry(0.05, 0.2, 0.09), materials.dark, 0, -0.13, -0.08);
  magazine.rotation.x = 0.18;
  const foregrip = add(new BoxGeometry(0.05, 0.13, 0.07), materials.grip, 0, -0.09, -0.32);
  foregrip.rotation.x = -0.1;
  add(new BoxGeometry(0.08, 0.06, 0.12), materials.glow, 0, 0.02, 0.04);
  add(new BoxGeometry(0.045, 0.025, 0.3), materials.dark, 0, 0.095, -0.14);
  add(new BoxGeometry(0.02, 0.035, 0.02), materials.glow, 0, 0.125, -0.26);
  add(new BoxGeometry(0.02, 0.035, 0.02), materials.glow, 0, 0.125, 0);
  const muzzle = new Object3D();
  muzzle.position.set(0, 0.05, -0.72);
  group.add(muzzle);
  const flash = createMuzzleFlash(materials.flashNortada, geometries);
  muzzle.add(flash);
  return { id: "nortada", group, muzzle, flash, flashMaterial: materials.flashNortada };
}

function styleButton(button: HTMLButtonElement): void {
  button.type = "button";
  button.style.cssText = [
    "min-height:44px",
    "padding:10px 12px",
    "border-radius:12px",
    "border:1px solid var(--line)",
    "background:var(--ink)",
    "color:var(--paper)",
    "font:600 13px system-ui,sans-serif",
    "touch-action:manipulation",
    "user-select:none",
    "-webkit-user-select:none",
  ].join(";");
}

export function createLisbonWeapons(scene: Scene, options: LisbonWeaponsOptions): LisbonWeapons {
  const system: WeaponSystem = createWeaponSystem();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];

  const body = new MeshStandardMaterial({ color: 0x1f4a52, roughness: 0.55, metalness: 0.35 });
  const accent = new MeshStandardMaterial({ color: 0xf2c078, roughness: 0.5, metalness: 0.25 });
  const dark = new MeshStandardMaterial({ color: 0x16242a, roughness: 0.7, metalness: 0.2 });
  const grip = new MeshStandardMaterial({ color: 0x2b2f2c, roughness: 0.9 });
  const glow = new MeshBasicMaterial({ color: 0xffb46b });
  const flashBrisa = new MeshBasicMaterial({
    color: 0xffe2a8,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const flashNortada = new MeshBasicMaterial({
    color: 0xc8f4ff,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const modelMaterials: ModelMaterials = {
    body,
    accent,
    dark,
    grip,
    glow,
    flashBrisa,
    flashNortada,
  };
  materials.push(body, accent, dark, grip, glow, flashBrisa, flashNortada);

  const weaponModel = new Group();
  weaponModel.name = "Lisboa weapons";
  const models: Record<WeaponId, WeaponModel> = {
    brisa: buildBrisa(modelMaterials, geometries),
    nortada: buildNortada(modelMaterials, geometries),
  };
  weaponModel.add(models.brisa.group, models.nortada.group);
  weaponModel.visible = false;

  const rigForearm = options.rig?.parts.rightForearm;
  const rigArm = options.rig?.parts.rightArm;
  const rigAttached = Boolean(rigForearm ?? rigArm);
  if (rigForearm) {
    rigForearm.add(weaponModel);
    weaponModel.position.set(0, -0.32, 0);
    weaponModel.rotation.set(-Math.PI / 2, 0, 0);
  } else if (rigArm) {
    rigArm.add(weaponModel);
    weaponModel.position.set(0, -0.58, 0);
    weaponModel.rotation.set(-Math.PI / 2, 0, 0);
  } else {
    scene.add(weaponModel);
  }

  const tracerGeometry = new CylinderGeometry(0.012, 0.012, 1, 5);
  const sparkGeometry = new BoxGeometry(0.028, 0.028, 0.028);
  const dustGeometry = new SphereGeometry(0.12, 6, 4);
  geometries.push(tracerGeometry, sparkGeometry, dustGeometry);

  const tracers: Tracer[] = [];
  for (let index = 0; index < 8; index += 1) {
    const material = new MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    materials.push(material);
    const mesh = new Mesh(tracerGeometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    tracers.push({ mesh, material, life: 0, maxLife: TRACER_SECONDS });
  }
  const sparks: Spark[] = [];
  for (let index = 0; index < 18; index += 1) {
    const material = new MeshBasicMaterial({
      color: 0xffc46b,
      transparent: true,
      opacity: 1,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    materials.push(material);
    const mesh = new Mesh(sparkGeometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    sparks.push({ mesh, material, velocity: new Vector3(), life: 0, maxLife: 0.3 });
  }
  const dusts: Dust[] = [];
  for (let index = 0; index < 8; index += 1) {
    const material = new MeshBasicMaterial({
      color: 0xd8c7a8,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    materials.push(material);
    const mesh = new Mesh(dustGeometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    dusts.push({
      mesh,
      material,
      velocity: new Vector3(),
      life: 0,
      maxLife: 0.55,
      baseScale: 1,
    });
  }

  const hud = document.createElement("div");
  hud.id = "weapon-hud";
  hud.setAttribute("role", "status");
  hud.setAttribute("aria-live", "polite");
  hud.style.cssText = [
    "position:absolute",
    "top:128px",
    "right:18px",
    "z-index:2",
    "display:none",
    "grid-template-columns:auto auto",
    "gap:2px 12px",
    "align-items:baseline",
    "padding:8px 12px",
    "border-radius:10px",
    "background:var(--ink)",
    "border:1px solid var(--line)",
    "color:var(--paper)",
    "font:600 12px/1.25 system-ui,sans-serif",
    "pointer-events:none",
    "min-width:148px",
  ].join(";");
  const nameEl = document.createElement("span");
  nameEl.style.cssText = "color:var(--gold);letter-spacing:0.04em";
  const ammoEl = document.createElement("span");
  ammoEl.style.cssText = "text-align:right;font-variant-numeric:tabular-nums";
  const stateEl = document.createElement("span");
  stateEl.style.cssText =
    "grid-column:1/-1;font-size:10px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.8";
  const reloadTrack = document.createElement("div");
  reloadTrack.style.cssText =
    "grid-column:1/-1;height:4px;border-radius:4px;background:#ffffff30;overflow:hidden;display:none";
  const reloadFill = document.createElement("i");
  reloadFill.style.cssText =
    "display:block;height:100%;background:var(--gold);transform-origin:left;transform:scaleX(0)";
  reloadTrack.append(reloadFill);
  const hintEl = document.createElement("span");
  hintEl.style.cssText =
    "grid-column:1/-1;font-size:10px;font-weight:500;opacity:0.65;letter-spacing:0.02em";
  hud.append(nameEl, ammoEl, stateEl, reloadTrack, hintEl);
  options.game.append(hud);

  const reticle = document.createElement("div");
  reticle.id = "weapon-reticle";
  reticle.setAttribute("aria-hidden", "true");
  reticle.style.cssText = [
    "position:absolute",
    "left:50%",
    "top:50%",
    "width:22px",
    "height:22px",
    "margin:-11px 0 0 -11px",
    "border:2px solid rgba(255,243,217,0.85)",
    "border-radius:50%",
    "box-shadow:0 0 0 1px rgba(17,36,45,0.5)",
    "pointer-events:none",
    "z-index:2",
    "display:none",
  ].join(";");
  const reticleDot = document.createElement("i");
  reticleDot.style.cssText =
    "position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:var(--gold)";
  reticle.append(reticleDot);
  options.game.append(reticle);

  const dock = document.createElement("div");
  dock.id = "weapon-dock";
  dock.setAttribute("role", "group");
  dock.setAttribute("aria-label", t("hudWeaponLabel"));
  dock.style.cssText = [
    "position:absolute",
    "right:10px",
    "bottom:170px",
    "z-index:3",
    "display:none",
    "flex-wrap:wrap",
    "justify-content:flex-end",
    "gap:8px",
    "max-width:190px",
  ].join(";");
  const drawButton = document.createElement("button");
  drawButton.dataset.weaponAction = "draw";
  const aimButton = document.createElement("button");
  aimButton.dataset.weaponAction = "aim";
  const fireButton = document.createElement("button");
  fireButton.dataset.weaponAction = "fire";
  const reloadButton = document.createElement("button");
  reloadButton.dataset.weaponAction = "reload";
  const switchButton = document.createElement("button");
  switchButton.dataset.weaponAction = "switch";
  for (const button of [drawButton, aimButton, fireButton, reloadButton, switchButton]) {
    styleButton(button);
    dock.append(button);
  }
  options.game.append(dock);

  let active = false;
  let fireHeld = false;
  let aimHeld = false;
  let touchAim = false;
  let disposed = false;
  let lastHudKey = "";
  let flashRemaining = 0;
  let activeFlash: WeaponModel | undefined;
  let tracerIndex = 0;
  let sparkIndex = 0;
  let dustIndex = 0;
  let lastShot: WeaponLastShot | undefined;
  const hazards: HazardPulse[] = [];
  const stats = {
    shots: 0,
    flashes: 0,
    tracers: 0,
    impacts: 0,
    sparks: 0,
    dust: 0,
    hazards: 0,
  };

  const cameraPosition = new Vector3();
  const cameraDirection = new Vector3();
  const right = new Vector3();
  const trueUp = new Vector3();
  const worldUp = new Vector3(0, 1, 0);
  const yAxis = new Vector3(0, 1, 0);
  const muzzleWorld = new Vector3();
  const tracerDirection = new Vector3();
  const tracerQuaternion = new Quaternion();
  const endPoint = new Vector3();

  function spawnTracer(start: Vector3, end: Vector3, color: number): void {
    const tracer = tracers[tracerIndex % tracers.length]!;
    tracerIndex += 1;
    tracerDirection.subVectors(end, start);
    const length = tracerDirection.length();
    if (length < 0.05) return;
    tracerDirection.normalize();
    tracer.mesh.position.copy(start).addScaledVector(tracerDirection, length / 2);
    tracerQuaternion.setFromUnitVectors(yAxis, tracerDirection);
    tracer.mesh.quaternion.copy(tracerQuaternion);
    tracer.mesh.scale.set(1, length, 1);
    tracer.material.color.setHex(color);
    tracer.material.opacity = 0.85;
    tracer.life = TRACER_SECONDS;
    tracer.maxLife = TRACER_SECONDS;
    tracer.mesh.visible = true;
    stats.tracers += 1;
  }

  function spawnImpact(point: Vector3): void {
    for (let index = 0; index < 5; index += 1) {
      const spark = sparks[sparkIndex % sparks.length]!;
      sparkIndex += 1;
      spark.mesh.position.copy(point);
      spark.velocity.set(
        (Math.random() * 2 - 1) * 2.4,
        1.2 + Math.random() * 2.2,
        (Math.random() * 2 - 1) * 2.4,
      );
      spark.life = 0.28 + Math.random() * 0.18;
      spark.maxLife = spark.life;
      spark.material.opacity = 1;
      spark.mesh.visible = true;
      stats.sparks += 1;
    }
    const dust = dusts[dustIndex % dusts.length]!;
    dustIndex += 1;
    dust.mesh.position.copy(point);
    dust.velocity.set(
      (Math.random() * 2 - 1) * 0.4,
      0.5 + Math.random() * 0.4,
      (Math.random() * 2 - 1) * 0.4,
    );
    dust.life = 0.55;
    dust.maxLife = 0.55;
    dust.baseScale = 0.7 + Math.random() * 0.5;
    dust.mesh.scale.setScalar(dust.baseScale);
    dust.material.opacity = 0.5;
    dust.mesh.visible = true;
    stats.dust += 1;
  }

  function fireShot(shot: WeaponShot): void {
    const spec = WEAPONS[shot.weapon];
    options.camera.getWorldPosition(cameraPosition);
    options.camera.getWorldDirection(cameraDirection);
    const yaw = (Math.random() * 2 - 1) * shot.spreadRadians;
    const pitch = (Math.random() * 2 - 1) * shot.spreadRadians;
    right.crossVectors(cameraDirection, worldUp);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    trueUp.crossVectors(right, cameraDirection).normalize();
    const direction = cameraDirection
      .clone()
      .addScaledVector(right, Math.tan(yaw))
      .addScaledVector(trueUp, Math.tan(pitch))
      .normalize();
    const origin = { x: cameraPosition.x, y: cameraPosition.y, z: cameraPosition.z };
    const dir = { x: direction.x, y: direction.y, z: direction.z };
    let hitDistance: number | undefined;
    const obstacle = options.obstacleProbe?.(origin, dir, spec.rangeM);
    if (obstacle !== undefined && obstacle >= 0 && obstacle <= spec.rangeM) hitDistance = obstacle;
    const ground = options.terrain?.raycastGround(origin, dir, spec.rangeM);
    if (ground && ground.distance >= 0 && ground.distance <= spec.rangeM) {
      if (hitDistance === undefined || ground.distance < hitDistance) hitDistance = ground.distance;
    }
    endPoint.copy(cameraPosition).addScaledVector(direction, hitDistance ?? spec.rangeM);
    const activeModel = models[shot.weapon];
    if (activeFlash && activeFlash !== activeModel) {
      activeFlash.flash.visible = false;
      activeFlash.flashMaterial.opacity = 0;
    }
    activeModel.muzzle.getWorldPosition(muzzleWorld);
    spawnTracer(muzzleWorld, endPoint, spec.tracerColor);
    if (hitDistance !== undefined) {
      spawnImpact(endPoint);
      stats.impacts += 1;
    }
    activeModel.flash.visible = true;
    activeModel.flashMaterial.opacity = 0.95;
    activeModel.flash.scale.setScalar(0.8 + Math.random() * 0.5);
    activeModel.flash.rotation.z = Math.random() * Math.PI * 2;
    flashRemaining = FLASH_SECONDS;
    activeFlash = activeModel;
    stats.flashes += 1;
    if (options.chase) {
      const yawKick = (Math.random() * 2 - 1) * shot.recoilKick * 0.35;
      options.chase.look(yawKick, -shot.recoilKick);
    }
    const p = options.player.state.position;
    options.audio?.gunshot({ x: p.x, y: p.y + 1.4, z: p.z }, shot.weapon);
    options.onCrime?.();
    hazards.push({ position: { x: p.x, y: p.y, z: p.z }, remaining: HAZARD_SECONDS });
    stats.hazards += 1;
    stats.shots += 1;
    lastShot = {
      weapon: shot.weapon,
      hit: hitDistance !== undefined,
      distance: hitDistance ?? spec.rangeM,
    };
  }

  function tryFire(): boolean {
    if (!active || disposed) return false;
    const result = system.fire();
    if (result.fired && result.shot) {
      fireShot(result.shot);
      renderHud(true);
      return true;
    }
    return false;
  }

  function clearHeld(): void {
    fireHeld = false;
    aimHeld = false;
    touchAim = false;
    system.setAiming(false);
  }

  function uiBlocked(): boolean {
    if (options.game.dataset.wheel === "open") return true;
    return Boolean(
      document.querySelector(
        ".game-menu:not([hidden]), .onboarding:not([hidden]), .lisboa-ui [role=dialog]:not([hidden], [hidden] *)",
      ),
    );
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!active || disposed || event.repeat || uiBlocked()) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (
      event.target instanceof Element &&
      event.target.closest("input, select, textarea, [contenteditable=true]")
    )
      return;
    if (event.code === "KeyQ") {
      event.preventDefault();
      event.stopImmediatePropagation();
      system.toggleDraw();
      if (!system.state.drawn) clearHeld();
      renderHud(true);
    } else if (event.code === "KeyR") {
      if (!system.state.drawn) return;
      if (system.reload()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      renderHud(true);
    } else if (event.code === "Digit1") {
      event.preventDefault();
      event.stopImmediatePropagation();
      system.select("brisa");
      renderHud(true);
    } else if (event.code === "Digit2") {
      event.preventDefault();
      event.stopImmediatePropagation();
      system.select("nortada");
      renderHud(true);
    }
  }

  function onMouseDown(event: MouseEvent): void {
    if (!active || disposed || uiBlocked()) return;
    if (!(event.target instanceof HTMLCanvasElement) || !event.target.closest("#game")) return;
    if (event.button === 0) {
      if (!system.state.drawn) return;
      fireHeld = true;
      tryFire();
    } else if (event.button === 2) {
      if (!system.state.drawn) return;
      aimHeld = true;
      system.setAiming(true);
      event.preventDefault();
    }
  }

  function onMouseUp(event: MouseEvent): void {
    if (event.button === 0) fireHeld = false;
    if (event.button === 2) {
      aimHeld = false;
      if (!touchAim) system.setAiming(false);
    }
  }

  function onContextMenu(event: MouseEvent): void {
    if (active && system.state.drawn) event.preventDefault();
  }

  function onBlur(): void {
    clearHeld();
  }

  function onVisibility(): void {
    if (document.visibilityState === "hidden") clearHeld();
  }

  function onResize(): void {
    renderHud(true);
  }

  drawButton.addEventListener("click", () => {
    if (!active) return;
    system.toggleDraw();
    if (!system.state.drawn) clearHeld();
    renderHud(true);
  });
  aimButton.addEventListener("click", () => {
    if (!active || !system.state.drawn) return;
    touchAim = !touchAim;
    system.setAiming(touchAim);
    renderHud(true);
  });
  fireButton.addEventListener("pointerdown", (event) => {
    if (!active) return;
    event.preventDefault();
    fireHeld = true;
    tryFire();
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"] as const)
    fireButton.addEventListener(type, () => {
      fireHeld = false;
    });
  reloadButton.addEventListener("click", () => {
    if (!active) return;
    system.reload();
    renderHud(true);
  });
  switchButton.addEventListener("click", () => {
    if (!active) return;
    system.next();
    renderHud(true);
  });

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("mousedown", onMouseDown);
  window.addEventListener("mouseup", onMouseUp);
  window.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("blur", onBlur);
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVisibility);
  const unsubscribePreferences = subscribePreferences(() => renderHud(true));

  function updateWeaponPose(): void {
    const state = system.state;
    weaponModel.visible = state.drawn;
    models.brisa.group.visible = state.active === "brisa";
    models.nortada.group.visible = state.active === "nortada";
    if (!state.drawn) {
      models.brisa.flash.visible = false;
      models.nortada.flash.visible = false;
      flashRemaining = 0;
      activeFlash = undefined;
      return;
    }
    const aim = state.aim;
    const recoil = state.recoil;
    if (rigAttached) {
      weaponModel.position.set(0.08 * aim, -0.32 + 0.02 * aim, 0.04 * recoil);
      weaponModel.rotation.set(-Math.PI / 2 + 0.08 * aim, 0, 0);
      const parts = options.rig?.parts;
      if (parts?.rightArm) {
        parts.rightArm.rotation.x = 1.25 + aim * 0.15 - recoil * 0.08;
        parts.rightArm.rotation.z = -0.32;
      }
      if (parts?.rightForearm) parts.rightForearm.rotation.x = 0.25 - aim * 0.15;
      if (parts?.leftArm) {
        parts.leftArm.rotation.x = 0.85 + aim * 0.35;
        parts.leftArm.rotation.z = -0.35;
      }
      if (parts?.leftForearm) parts.leftForearm.rotation.x = 0.5;
    } else {
      const p = options.player.state.position;
      const heading = options.player.state.heading;
      const forwardX = -Math.sin(heading);
      const forwardZ = -Math.cos(heading);
      const rightX = Math.cos(heading);
      const rightZ = -Math.sin(heading);
      const side = 0.3 - aim * 0.14;
      const ahead = 0.38 + aim * 0.12 - recoil * 0.04;
      weaponModel.position.set(
        p.x + rightX * side + forwardX * ahead,
        p.y + 1.12 + aim * 0.12 + recoil * 0.02,
        p.z + rightZ * side + forwardZ * ahead,
      );
      weaponModel.rotation.set(0.04 - aim * 0.06, heading, 0);
    }
  }

  function updateEffects(deltaSeconds: number): void {
    for (const tracer of tracers) {
      if (tracer.life <= 0) continue;
      tracer.life = Math.max(0, tracer.life - deltaSeconds);
      tracer.material.opacity = (tracer.life / tracer.maxLife) * 0.85;
      if (tracer.life === 0) tracer.mesh.visible = false;
    }
    for (const spark of sparks) {
      if (spark.life <= 0) continue;
      spark.life = Math.max(0, spark.life - deltaSeconds);
      spark.velocity.y -= 9.8 * deltaSeconds;
      spark.mesh.position.addScaledVector(spark.velocity, deltaSeconds);
      spark.material.opacity = spark.life / spark.maxLife;
      if (spark.life === 0) spark.mesh.visible = false;
    }
    for (const dust of dusts) {
      if (dust.life <= 0) continue;
      dust.life = Math.max(0, dust.life - deltaSeconds);
      dust.mesh.position.addScaledVector(dust.velocity, deltaSeconds);
      const progress = 1 - dust.life / dust.maxLife;
      dust.mesh.scale.setScalar(dust.baseScale * (1 + progress * 1.6));
      dust.material.opacity = 0.5 * (1 - progress);
      if (dust.life === 0) dust.mesh.visible = false;
    }
    if (flashRemaining > 0) {
      flashRemaining = Math.max(0, flashRemaining - deltaSeconds);
      if (activeFlash) {
        activeFlash.flashMaterial.opacity = (flashRemaining / FLASH_SECONDS) * 0.95;
        if (flashRemaining === 0) {
          activeFlash.flash.visible = false;
          activeFlash = undefined;
        }
      }
    }
  }

  function renderHud(force = false): void {
    const state = system.state;
    const spec = WEAPONS[state.active];
    const ammo = state.ammo[state.active];
    const mode = state.reloading ? "reloading" : state.drawn ? "ready" : "stowed";
    const touch = document.body.classList.contains("touch");
    const compact = touch || window.innerWidth <= 700;
    reticle.style.transform = `scale(${state.aiming ? 0.72 : 1.15})`;
    reticle.style.opacity = state.reloading ? "0.35" : "0.9";
    const key = `${state.active}|${ammo}|${mode}|${state.aiming}|${state.reloadProgress.toFixed(2)}|${active}|${touch}|${compact}`;
    if (!force && key === lastHudKey) return;
    lastHudKey = key;
    hud.style.display = active ? "grid" : "none";
    reticle.style.display = active && state.drawn ? "block" : "none";
    hud.dataset.weapon = state.active;
    hud.dataset.ammo = String(ammo);
    hud.dataset.state = mode;
    hud.dataset.aim = String(state.aiming);
    options.game.dataset.weapon = state.active;
    options.game.dataset.ammo = String(ammo);
    options.game.dataset.weaponState = mode;
    options.game.dataset.aiming = String(state.aiming);
    options.game.dataset.weaponShots = String(state.shotsFired);
    options.game.dataset.weaponReloads = String(state.reloads);
    options.game.dataset.weaponTracers = String(stats.tracers);
    options.game.dataset.weaponFlashes = String(stats.flashes);
    options.game.dataset.weaponImpacts = String(stats.impacts);
    options.game.dataset.weaponHazards = String(stats.hazards);
    options.game.dataset.weaponHit = lastShot ? String(lastShot.hit) : "";
    nameEl.textContent = spec.name;
    ammoEl.textContent = `${ammo} / ∞`;
    stateEl.textContent = state.reloading
      ? t("hudWeaponReloading")
      : state.aiming
        ? t("hudWeaponAiming")
        : state.drawn
          ? t("hudWeaponReady")
          : t("hudWeaponStowed");
    hud.setAttribute("aria-label", t("hudWeaponAmmo", { weapon: spec.name, ammo }));
    reloadTrack.style.display = state.reloading ? "block" : "none";
    reloadFill.style.transform = `scaleX(${state.reloadProgress})`;
    hintEl.textContent = t("hudWeaponHint");
    hintEl.style.display = touch ? "none" : "block";
    dock.style.display = active && touch ? "flex" : "none";
    drawButton.textContent = state.drawn ? t("hudWeaponStow") : t("hudWeaponDraw");
    aimButton.textContent = t("hudWeaponAim");
    aimButton.setAttribute("aria-pressed", String(state.aiming));
    fireButton.textContent = t("hudWeaponFire");
    reloadButton.textContent = t("hudWeaponReload");
    switchButton.textContent = t("hudWeaponSwitch");
    hud.style.top = compact ? "170px" : "128px";
    hud.style.right = compact ? "8px" : "18px";
  }

  function update(deltaSeconds: number, nextActive: boolean): void {
    if (disposed) return;
    active = nextActive;
    if (!active) {
      if (system.state.drawn) system.stow();
      clearHeld();
    }
    system.setAiming(active && (aimHeld || touchAim));
    const step = system.step(deltaSeconds);
    if (step.reloaded) renderHud(true);
    if (active && fireHeld && system.state.drawn && system.spec.automatic) tryFire();
    for (const hazard of hazards) hazard.remaining -= deltaSeconds;
    while (hazards.length > 0 && hazards[0]!.remaining <= 0) hazards.shift();
    updateWeaponPose();
    updateEffects(deltaSeconds);
    renderHud();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("mousedown", onMouseDown);
    window.removeEventListener("mouseup", onMouseUp);
    window.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVisibility);
    unsubscribePreferences();
    hud.remove();
    reticle.remove();
    dock.remove();
    weaponModel.removeFromParent();
    for (const tracer of tracers) tracer.mesh.removeFromParent();
    for (const spark of sparks) spark.mesh.removeFromParent();
    for (const dust of dusts) dust.mesh.removeFromParent();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  renderHud(true);

  return {
    get state() {
      return system.state;
    },
    get hazards() {
      return hazards.map((hazard) => hazard.position);
    },
    get stats() {
      return { ...stats };
    },
    get lastShot() {
      return lastShot;
    },
    update,
    draw() {
      const changed = system.draw();
      renderHud(true);
      return changed;
    },
    stow() {
      const changed = system.stow();
      clearHeld();
      renderHud(true);
      return changed;
    },
    toggleDraw() {
      const changed = system.toggleDraw();
      if (!system.state.drawn) clearHeld();
      renderHud(true);
      return changed;
    },
    aim(value: boolean) {
      touchAim = value;
      system.setAiming(value && active);
      renderHud(true);
    },
    fire() {
      const fired = tryFire();
      renderHud(true);
      return fired;
    },
    reload() {
      const started = system.reload();
      renderHud(true);
      return started;
    },
    select(id: WeaponId) {
      const changed = system.select(id);
      renderHud(true);
      return changed;
    },
    next() {
      const id = system.next();
      renderHud(true);
      return id;
    },
    refill() {
      system.refill();
      renderHud(true);
    },
    dispose,
  };
}
