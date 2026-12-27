import type { GameRuntime } from "./runtime";
import { PROGRESS_KEYS } from "./progress";
import { Quaternion, Vector3 } from "three";
import { accessibility } from "./accessibility";
import {
  CriticalVectorSpring,
  stepCriticalAngleSpring,
  stepCriticalSpring,
  type CriticalSpringState,
} from "./camera-spring";
import type { PlayerState, Vec3 } from "../contracts";
import {
  addTrauma,
  closestApproach,
  createShake,
  impactTrauma,
  isNearMiss,
  SHAKE,
  stepShake,
} from "./camera-shake";
import {
  applyTransition,
  shouldBlend,
  TRANSITION,
  type CameraTransition,
} from "./camera-transition";

function wrapAngle(angle: number) {
  const wrapped = angle % (Math.PI * 2);
  if (wrapped > Math.PI) return wrapped - Math.PI * 2;
  if (wrapped < -Math.PI) return wrapped + Math.PI * 2;
  return wrapped;
}

export function shortestAngle(from: number, to: number) {
  return wrapAngle(to - from);
}

export function dampAngle(current: number, target: number, rate: number, frameSeconds: number) {
  return wrapAngle(current + shortestAngle(current, target) * (1 - Math.exp(-rate * frameSeconds)));
}

/** Trade lost horizontal distance for elevation as a wall shortens the boom.
 * Return how far to pull the aim back from the road towards the chassis. */
export function frameTightCorner(eye: Vector3, base: Vec3, halfLength: number) {
  const horizontal = Math.hypot(eye.x - base.x, eye.z - base.z);
  // Start aiming down just inside the resting distance. A long bus must
  // still use its usual chase view on an unobstructed road.
  const reach = 7 + (halfLength - 1.86) * 1.85;
  if (horizontal >= reach) return 0;
  const t = Math.min(1, (reach - horizontal) / (reach * 0.32));
  const blend = t * t * (3 - 2 * t);
  const radius = reach - 0.85;
  if (horizontal < radius)
    eye.y = Math.max(eye.y, base.y + Math.sqrt(radius * radius - horizontal * horizontal));
  return blend;
}

interface CameraFrame {
  p: Vec3;
  heading: number;
  speedMps: number;
  driving: boolean;
  walking: boolean;
  lookBack: boolean;
  yawStep: number;
  pitchStep: number;
  aerial: boolean;
  cabView: boolean;
  visibleWalker: PlayerState;
  indoors: NonNullable<GameRuntime["interiors"]>["inside"];
  frameSeconds: number;
  frames: number;
}

/** Look pitch of the chase rig at rest: eye 4.1 m up, aim 1.4 m up, 9.1 m apart. */
export function restChasePitch(extraLength: number, lift: number, orbitPitch: number) {
  const rise = 4.1 + lift + orbitPitch * 4 - (1.4 + lift * 0.36);
  return -Math.atan2(rise, 7.1 + extraLength * 1.85 + 2);
}

/** Look pitch (radians, negative looks down) from `eye` towards `aim`. */
export function chasePitch(eye: Vec3, aim: Vec3) {
  return Math.atan2(aim.y - eye.y, Math.hypot(aim.x - eye.x, aim.z - eye.z));
}

export function createGameCamera(runtime: GameRuntime) {
  const {
    play,
    camera,
    walkers,
    contacts,
    terrain,
    groundHeight,
    walker,
    flash,
    tr,
    startOnTitle,
    scenic,
    atBica,
    rig,
    chase,
    events,
    motorPool,
    playerFade,
    renderer,
  } = runtime;
  /** Miradouro panorama: the camera stands at the balustrade and pans. */
  let panorama:
    | { name: string; eye: { x: number; y: number; z: number }; heading: number; t: number }
    | undefined;
  function startPanorama(
    view: NonNullable<ReturnType<NonNullable<GameRuntime["landmarks"]>["viewpoint"]>>,
  ) {
    panorama = { name: view.name, eye: view.eye, heading: view.heading, t: 0 };
    let found: string[] = [];
    try {
      found = JSON.parse(localStorage.getItem(PROGRESS_KEYS.viewpoints) ?? "[]") as string[];
    } catch {
      found = [];
    }
    if (!found.includes(view.id)) {
      found.push(view.id);
      try {
        localStorage.setItem(PROGRESS_KEYS.viewpoints, JSON.stringify(found));
      } catch {
        // Private mode: discovery just is not remembered.
      }
      flash(
        tr(
          `${view.name} · miradouro ${found.length} of 5 found`,
          `${view.name} · miradouro ${found.length} de 5 descobertos`,
        ),
      );
    }
  }
  const target = new Vector3();
  const smoothTarget = new Vector3();
  const closeAim = new Vector3();
  const cameraPosition = new Vector3();
  const vehicleCameraPivot = new Vector3();
  const vehicleCameraProbe = walkers?.composeCameraProbes(
    contacts?.obstacleProbe,
    walkers.createTerrainCameraProbe(terrain),
  );
  let lookingBack = false;
  let carLook = 0;
  let carPitch = 0;
  let smoothedHeight: number | undefined;
  let chaseHeading: CriticalSpringState | undefined;
  let hasSmoothTarget = false;
  const eyeSpring = new CriticalVectorSpring();
  const targetSpring = new CriticalVectorSpring();
  const lookAheadSpring: CriticalSpringState = { value: 0, velocity: 0 };
  const fovSpring: CriticalSpringState = { value: camera.fov, velocity: 0 };
  // R13.5 horizon hold: the chase look pitch springs towards the rig's rest
  // angle, so speed changes on a descent (which stretch the lagging boom) no
  // longer tilt the horizon.
  const pitchSpring: CriticalSpringState = { value: 0, velocity: 0 };
  let pitchHeld = false;
  // R13.4: impact and near-miss shake, undone before the next frame's rig
  // update so it never feeds back into the springs or the on-foot boom.
  const shake = createShake();
  const shakeOffset = { x: 0, y: 0, roll: 0 };
  const appliedShake = new Vector3();
  const shakeAxis = new Vector3();
  let nearMissClock = 0;
  const nearMissCooldown = new Map<string, number>();
  events.on("vehicle:impact", ({ vehicleId, severity }) => {
    if (play.motor && vehicleId === play.motor.id) addTrauma(shake, impactTrauma(severity));
  });
  // R13.4: blend between camera modes instead of cutting.
  const transition: CameraTransition = {
    fromPosition: new Vector3(),
    fromQuaternion: new Quaternion(),
    elapsed: 0,
    duration: TRANSITION.seconds,
    active: false,
  };
  let lastMode = "";
  const lastPosition = new Vector3();
  const lastQuaternion = new Quaternion();
  // R13.3: hold the right mouse button to aim over the shoulder on foot.
  let aiming = false;
  const canvas = renderer.domElement;
  canvas.addEventListener("mousedown", (event) => {
    if (event.button === 2) aiming = true;
  });
  window.addEventListener("mouseup", (event) => {
    if (event.button === 2) aiming = false;
  });
  window.addEventListener("blur", () => (aiming = false));
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  const fadePivot = new Vector3();

  /** Checks passing traffic ten times a second for a fast, close pass. */
  function detectNearMiss(frameSeconds: number) {
    nearMissClock += frameSeconds;
    if (nearMissClock < 0.1 || !play.motor || !motorPool) return;
    nearMissClock = 0;
    const own = play.motor.pose;
    if (Math.abs(own.speedMps) < 6) return;
    const ownVx = own.forward.x * own.speedMps;
    const ownVz = own.forward.z * own.speedMps;
    const now = performance.now();
    for (const other of motorPool.values()) {
      if (other === play.motor || other.disposed) continue;
      const pose = other.pose;
      const dx = pose.position.x - own.position.x;
      const dz = pose.position.z - own.position.z;
      if (dx * dx + dz * dz > 30 * 30) continue;
      const vx = pose.forward.x * pose.speedMps - ownVx;
      const vz = pose.forward.z * pose.speedMps - ownVz;
      const pass = closestApproach(dx, dz, vx, vz, 0.12);
      if (pass.time >= 0.12 || !isNearMiss(Math.hypot(vx, vz), pass.distance)) continue;
      if ((nearMissCooldown.get(other.id) ?? 0) > now) continue;
      nearMissCooldown.set(other.id, now + 2500);
      addTrauma(shake, SHAKE.nearMiss);
    }
  }
  const levelAim = new Vector3();
  let previousVehicleHeading: number | undefined;
  let manualOrbitIdle = 10;

  function update({
    p,
    heading,
    speedMps,
    driving,
    walking,
    lookBack,
    yawStep,
    pitchStep,
    aerial,
    cabView,
    visibleWalker,
    indoors,
    frameSeconds,
    frames,
  }: CameraFrame) {
    if (appliedShake.lengthSq() > 0) {
      camera.position.sub(appliedShake);
      appliedShake.set(0, 0, 0);
    }
    const motorPose = play.motor?.pose;
    const reduced = document.documentElement.dataset.reducedMotion === "true";
    const smooth = reduced || document.documentElement.dataset.cameraShake === "false";
    let height = play.ride
      ? play.ride.position.y - 1
      : driving && play.motor && motorPose
        ? motorPose.position.y - play.motor.spec.rideHeight
        : walking && walker
          ? p.y
          : groundHeight(p);
    // Camera shake comes from real suspension travel, not a random offset.
    // Filter the vertical target as well as the eye over bumps and cobbles.
    if (driving && smooth && smoothedHeight !== undefined && Math.abs(smoothedHeight - height) < 2)
      height = smoothedHeight + (height - smoothedHeight) * (1 - Math.exp(-7 * frameSeconds));
    smoothedHeight = driving && smooth ? height : undefined;
    const recenter = Math.exp(-5 * frameSeconds);
    if (yawStep) {
      carLook = Math.max(-1.6, Math.min(1.6, carLook + yawStep));
      manualOrbitIdle = 0;
    } else {
      manualOrbitIdle += frameSeconds;
      if (manualOrbitIdle > 1.5) carLook *= recenter;
    }
    if (pitchStep) {
      carPitch = Math.max(-0.65, Math.min(0.65, carPitch + pitchStep));
      manualOrbitIdle = 0;
    } else if (manualOrbitIdle > 1.5) carPitch *= recenter;
    const facing = lookBack ? -1 : 1;
    const ferry = play.ride?.kind === "ferry" && !aerial;
    const yawRate =
      previousVehicleHeading === undefined || frameSeconds <= 0
        ? 0
        : shortestAngle(previousVehicleHeading, heading) / frameSeconds;
    previousVehicleHeading = heading;
    const lookAheadTarget =
      driving && !aerial && Math.abs(yawRate) < 12
        ? Math.max(-0.32, Math.min(0.32, yawRate * 0.18))
        : 0;
    stepCriticalSpring(lookAheadSpring, lookAheadTarget, 5, frameSeconds);
    const desiredHeading =
      heading + (ferry ? 0.58 : driving && !lookBack ? carLook + lookAheadSpring.value : 0);
    if (driving && !aerial) {
      if (chaseHeading === undefined || frames === 0 || lookBack !== lookingBack)
        chaseHeading = { value: desiredHeading, velocity: 0 };
      else if (Math.abs(shortestAngle(chaseHeading.value, desiredHeading)) > 1.8)
        chaseHeading = { value: desiredHeading, velocity: 0 };
      else stepCriticalAngleSpring(chaseHeading, desiredHeading, 6.5, frameSeconds);
    } else chaseHeading = undefined;
    const viewHeading =
      driving && !aerial ? (chaseHeading?.value ?? desiredHeading) : desiredHeading;
    const forwardX = -Math.sin(viewHeading) * facing;
    const forwardZ = -Math.cos(viewHeading) * facing;
    const speedLinear = driving && !reduced ? Math.min(1, Math.abs(speedMps) / 30) : 0;
    const speedCamera = speedLinear * speedLinear * (3 - 2 * speedLinear);
    // Keep the rear of a long vehicle below the horizon and bring small bikes closer.
    const extraLength = driving && play.motor ? play.motor.spec.halfExtents.z - 1.86 : 0;
    const lift = extraLength * (extraLength < 0 ? 1 : 0.66);
    const cameraDistance = aerial
      ? 150
      : (play.ride?.camera.distance ?? 7.1 + extraLength * 1.85 + speedCamera * 1.4);
    const targetDistance = aerial ? 80 : 2;
    target.set(
      p.x + forwardX * targetDistance,
      height + 1.4 + lift * 0.36,
      p.z + forwardZ * targetDistance,
    );
    cameraPosition.set(
      p.x - forwardX * cameraDistance,
      height +
        (aerial
          ? 145
          : (play.ride?.camera.height ?? 4.1 + lift + speedCamera * 0.8) +
            (driving ? carPitch * 4 : 0)),
      p.z - forwardZ * cameraDistance,
    );
    let cameraShortened = false;
    let closeBlend = 0;
    if (panorama) {
      panorama.t += frameSeconds;
      const yaw = panorama.heading + (reduced ? 0 : Math.sin(panorama.t * 0.3) * 0.6);
      const { eye } = panorama;
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(eye.x - Math.sin(yaw) * 80, eye.y - 14, eye.z - Math.cos(yaw) * 80);
      if (panorama.t > 21) panorama = undefined;
    } else if (play.cameraOverride) {
      camera.position.set(...play.cameraOverride.eye);
      camera.lookAt(...play.cameraOverride.look);
    } else if (runtime.visit?.moving) {
      camera.position.set(p.x - 0.15, p.y + 1.62, p.z + 0.46);
      camera.lookAt(p.x + 20, p.y - 2.3, p.z + 2.4);
    } else if (indoors) {
      camera.position.copy(indoors.set.camera.eye);
      camera.lookAt(indoors.set.camera.look);
    } else if (frames === 0 && startOnTitle && !scenic && !atBica) {
      camera.position.set(-49, 14, 57);
      camera.lookAt(-46, 7, -73);
      if (rig) rig.group.visible = false;
    } else if (cabView && ferry) {
      // Clear the forward glazing and look past the guard rail to the far bank.
      const dx = -Math.sin(heading),
        dz = -Math.cos(heading);
      camera.position.set(p.x + dx * 16.15 - dz * 1.38, p.y + 1, p.z + dz * 16.15 + dx * 1.38);
      camera.lookAt(p.x + dx * 60, p.y - 4.9, p.z + dz * 60);
    } else if (cabView && play.ride?.kind === "tram" && !aerial) {
      const dx = -Math.sin(play.ride.heading);
      const dz = -Math.cos(play.ride.heading);
      // Far enough back for the cab pillars to frame the street.
      const { pitch } = play.ride;
      const reach = 3.45 * Math.cos(pitch) - 2.07 * Math.sin(pitch);
      const rise = 3.45 * Math.sin(pitch) + 2.07 * Math.cos(pitch);
      camera.position.set(p.x + dx * reach, p.y - 1 + rise, p.z + dz * reach);
      camera.lookAt(
        camera.position.x + dx * 35,
        camera.position.y + 35 * Math.tan(pitch - 0.035),
        camera.position.z + dz * 35,
      );
    } else if (chase && walking && !aerial) {
      chase.headBob = !reduced && document.documentElement.dataset.headBob === "true";
      chase.setAim(aiming || play.aimHeld);
      chase.update(frameSeconds, visibleWalker);
      // R13.2: dissolve the player when a wall pushes the camera into them.
      fadePivot.set(
        visibleWalker.position.x,
        visibleWalker.position.y + 1.5,
        visibleWalker.position.z,
      );
      const t = Math.max(0, Math.min(1, (camera.position.distanceTo(fadePivot) - 0.45) / 0.6));
      playerFade.value = t * t * (3 - 2 * t);
    } else {
      if (
        frames === 0 ||
        lookBack !== lookingBack ||
        camera.position.distanceToSquared(cameraPosition) > 130 ** 2
      ) {
        camera.position.copy(cameraPosition);
        eyeSpring.reset(cameraPosition);
      } else {
        if (!eyeSpring.active) eyeSpring.reset(camera.position);
        eyeSpring.update(cameraPosition, 7, frameSeconds, camera.position);
      }
      if (driving && !aerial) {
        vehicleCameraPivot.set(p.x, height + 1.55 + Math.max(0, lift * 0.62), p.z);
        cameraShortened =
          walkers?.constrainCameraBoom(
            camera.position,
            vehicleCameraPivot,
            vehicleCameraProbe,
            0.38,
          ) ?? false;
        if (play.motor && motorPose) {
          const eyeY = camera.position.y;
          closeBlend = frameTightCorner(
            camera.position,
            motorPose.groundPosition,
            play.motor.spec.halfExtents.z,
          );
          if (camera.position.y > eyeY && walkers) {
            cameraShortened =
              walkers.constrainCameraBoom(
                camera.position,
                vehicleCameraPivot,
                vehicleCameraProbe,
                0.38,
              ) || cameraShortened;
          }
        }
      }
      if (
        !hasSmoothTarget ||
        frames === 0 ||
        lookBack !== lookingBack ||
        smoothTarget.distanceToSquared(target) > 24 ** 2
      ) {
        smoothTarget.copy(target);
        targetSpring.reset(target);
      } else {
        if (!targetSpring.active) targetSpring.reset(smoothTarget);
        targetSpring.update(target, 10, frameSeconds, smoothTarget);
      }
      hasSmoothTarget = true;
      const dx = smoothTarget.x - camera.position.x;
      const dz = smoothTarget.z - camera.position.z;
      const reach = Math.hypot(dx, dz);
      if (closeBlend && motorPose) {
        closeAim.copy(motorPose.position).lerp(smoothTarget, 1 - closeBlend);
        camera.lookAt(closeAim);
        pitchHeld = false;
      } else if (driving && !aerial && !play.ride && !cameraShortened && reach > 0.5) {
        // Hold the horizon: the look pitch is the rig's rest angle (plus any
        // manual orbit), not the instantaneous eye-to-target line. Speed,
        // hills and the different eye and target lags move the eye; they do
        // not tilt the view.
        const desired = restChasePitch(extraLength, lift, carPitch);
        if (!pitchHeld || frames === 0) {
          pitchSpring.value = chasePitch(camera.position, smoothTarget);
          pitchSpring.velocity = 0;
        }
        stepCriticalSpring(pitchSpring, desired, 3.5, frameSeconds);
        pitchHeld = true;
        levelAim.set(
          smoothTarget.x,
          camera.position.y + Math.tan(pitchSpring.value) * reach,
          smoothTarget.z,
        );
        camera.lookAt(levelAim);
      } else {
        camera.lookAt(smoothTarget);
        pitchHeld = false;
      }
    }
    if (play.cameraOverride || panorama || indoors || (chase && walking && !aerial)) {
      hasSmoothTarget = false;
      eyeSpring.clear();
      targetSpring.clear();
      pitchHeld = false;
    }
    // The wall fade belongs to the chase boom. Photo mode and other overrides
    // must not inherit it, or the player vanishes from their own picture.
    if (play.cameraOverride || panorama || indoors || !(chase && walking && !aerial))
      playerFade.value = 1;
    if (!walking) aiming = false;
    const mode = panorama
      ? "panorama"
      : play.cameraOverride || runtime.visit?.moving
        ? "override"
        : indoors
          ? "indoors"
          : aerial
            ? "aerial"
            : cabView && play.ride
              ? `cab-${play.ride.kind}`
              : walking
                ? "foot"
                : driving
                  ? "car"
                  : play.ride
                    ? `ride-${play.ride.kind}`
                    : "other";
    if (
      frames > 0 &&
      lastMode &&
      mode !== "override" &&
      shouldBlend(lastMode, mode, camera.position.distanceTo(lastPosition))
    ) {
      transition.fromPosition.copy(lastPosition);
      transition.fromQuaternion.copy(lastQuaternion);
      transition.elapsed = 0;
      transition.duration = reduced ? TRANSITION.reducedSeconds : TRANSITION.seconds;
      transition.active = true;
    } else if (mode === "override" || frames === 0) transition.active = false;
    applyTransition(transition, camera.position, camera.quaternion, frameSeconds);
    lastMode = mode;
    lastPosition.copy(camera.position);
    lastQuaternion.copy(camera.quaternion);
    if (driving && !aerial) detectNearMiss(frameSeconds);
    const shakeScale =
      !reduced && document.documentElement.dataset.cameraShake !== "false" && driving && !aerial
        ? 1
        : 0;
    stepShake(shake, frameSeconds, shakeScale, shakeOffset);
    if (shakeOffset.x || shakeOffset.y || shakeOffset.roll) {
      shakeAxis.set(1, 0, 0).applyQuaternion(camera.quaternion);
      appliedShake.copy(shakeAxis).multiplyScalar(shakeOffset.x);
      shakeAxis.set(0, 1, 0).applyQuaternion(camera.quaternion);
      appliedShake.addScaledVector(shakeAxis, shakeOffset.y);
      camera.position.add(appliedShake);
      camera.rotateZ(shakeOffset.roll);
    }
    const nextFov =
      (play.cameraOverride?.fov ??
        accessibility.fieldOfView +
          (!play.cameraOverride && !aerial && !panorama ? speedCamera * 5 : 0)) -
      (walking && chase && !aerial ? chase.aimBlend * 9 : 0);
    stepCriticalSpring(fovSpring, nextFov, 4, frameSeconds);
    if (Math.abs(fovSpring.value - camera.fov) > 0.025) {
      camera.fov = fovSpring.value;
      camera.updateProjectionMatrix();
    }
    lookingBack = lookBack;

    return cameraShortened;
  }
  return {
    update,
    startPanorama,
    get panorama() {
      return panorama;
    },
    cancelPanorama() {
      panorama = undefined;
    },
  };
}
