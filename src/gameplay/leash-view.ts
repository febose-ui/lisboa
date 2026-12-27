import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  Vector3,
} from "three";
import { contactFalloff } from "../stubs/lisbon-contact-shadows";
import type { Sculpts } from "../world/landmarks/lisbon/sculpts";
import { panelTexture } from "./leash-material";
import type { PlayerRig } from "../player/rig";
import { Leash, radius, reach } from "./leash";

export function createLeashView(model: Leash) {
  const group = new Group();
  const ball: Mesh<import("three").BufferGeometry, MeshStandardMaterial> = new Mesh(
    new SphereGeometry(radius, 16, 12),
    new MeshStandardMaterial({ map: panelTexture(), roughness: 0.58, emissive: 0x19140e }),
  );
  ball.receiveShadow = true;
  ball.name = "practice:ball";
  const shade = contactFalloff();
  function contact(size: number) {
    const mesh = new Mesh(
      new CircleGeometry(size, 32),
      new MeshBasicMaterial({
        alphaMap: shade,
        color: 0x211810,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }
  const shadow = contact(radius * 2);
  const grip: Mesh<import("three").BufferGeometry, MeshStandardMaterial> = new Mesh(
    new CylinderGeometry(0.035, 0.035, 0.15, 12),
    new MeshStandardMaterial({ color: 0xe67836, roughness: 0.45 }),
  );
  grip.rotation.z = Math.PI / 2;
  const hand = new Vector3();
  const count = 16;
  const rope = new InstancedMesh(
    new CylinderGeometry(0.012, 0.012, 1, 8),
    new MeshStandardMaterial({ roughness: 0.72 }),
    count,
  );
  rope.frustumCulled = false;
  const slack = new Color(0x0c5760),
    tight = new Color(0xff792c);
  const joint = new Object3D(),
    up = new Vector3(0, 1, 0),
    a = new Vector3(),
    b = new Vector3(),
    axis = new Vector3();
  group.add(ball, shadow, rope, grip);
  group.name = "practice:leash";
  group.visible = false;
  return {
    group,
    fit(parts: Sculpts) {
      const leather = parts.get("bola"),
        handle = parts.get("punho");
      if (!leather || !handle || leather === ball.geometry) return;
      ball.geometry.dispose();
      grip.geometry.dispose();
      ball.material.map?.dispose();
      ball.material.map = null;
      ball.geometry = leather;
      grip.geometry = handle;
      grip.rotation.z = 0;
      for (const mesh of [ball, grip]) {
        mesh.material.color.set(0xffffff);
        mesh.material.vertexColors = true;
        mesh.material.needsUpdate = true;
      }
    },
    draw(rig?: PlayerRig) {
      const parts = rig?.parts;
      const arm = parts?.leftForearm;
      if (rig && parts && arm) {
        // The +X limb is on screen right when facing -Z.
        parts.leftArm.rotation.z = 0.34;
        parts.leftArm.rotation.x = 0.22 + parts.leftArm.rotation.x * 0.12;
        arm.rotation.x = 0.52 + 0.26 * model.kickPose;
        parts.leftLeg.rotation.x += model.kickPose * 0.97;
        parts.leftLeg.rotation.z += model.kickPose * 0.32;
        parts.leftFoot.rotation.x -= model.kickPose * 0.56;
        arm.localToWorld(hand.set(0, -0.3, 0));
        grip.rotation.y = rig.group.rotation.y;
      } else hand.copy(model.anchor);

      grip.position.copy(hand);
      const p = model.position,
        start = hand;
      if (group.visible) {
        axis.subVectors(p, ball.position);
        axis.set(axis.z, 0, -axis.x);
        const travel = axis.length();
        if (travel > 0) ball.rotateOnWorldAxis(axis.normalize(), travel / radius);
      } else ball.quaternion.identity();
      group.visible = true;
      ball.position.copy(p);

      const squash = model.impact * 0.09;
      ball.scale.set(1 + squash, 1 - squash, 1 + squash);
      shadow.position.set(p.x, model.floor + 0.025, p.z);
      shadow.material.opacity = 0.72 / (1 + Math.max(0, p.y - model.floor - radius) * 2);
      const tension = Math.min(1, start.distanceTo(p) / reach);
      rope.material.color
        .copy(slack)
        .lerp(tight, Math.max(model.impact, Math.max(0, (tension - 0.7) / 0.3)));
      const bow = 0.17 * (1 - tension);
      const yaw = rig?.group.rotation.y ?? 0;
      const sideX = bow * Math.cos(yaw),
        sideZ = -bow * Math.sin(yaw);
      a.copy(start);
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        b.lerpVectors(start, p, t);
        const bend = 4 * t * (1 - t);
        b.x += sideX * bend;
        b.z += sideZ * bend;
        b.y = Math.max(model.floor + 0.035, b.y - 1.16 * (1 - tension) * t * (1 - t));
        axis.subVectors(b, a);
        joint.position.lerpVectors(a, b, 0.5);
        joint.scale.y = axis.length() + 0.005;
        joint.quaternion.setFromUnitVectors(up, axis.normalize());
        joint.updateMatrix();
        rope.setMatrixAt(i - 1, joint.matrix);
        a.copy(b);
      }
      rope.instanceMatrix.needsUpdate = true;
    },
  };
}
