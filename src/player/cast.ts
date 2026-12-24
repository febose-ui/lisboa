import { Group, type Material, type Mesh, type Scene } from "three";
import { applyDitherFade } from "../rendering/dither-fade";
import { castMember } from "./looks";
import { CHARACTER_IDS, type CharacterId } from "./roster";
import { createPlayerRig, type PlayerRig } from "./rig";

interface Member {
  readonly rig: PlayerRig;
  /** Camera screen-door fade; each body has its own so bystanders stay solid. */
  readonly fade: { value: number };
}

/**
 * The three playable bodies behind one `PlayerRig`. The game keeps posing,
 * hiding and moving `rig`; `setActive` changes who that is. The others can
 * stand in the scene as bystanders.
 */
export function createPlayerCast(scene: Scene) {
  const group = new Group();
  group.name = "lisboa-player-cast";
  scene.add(group);
  const members = new Map<CharacterId, Member>();

  function join(id: CharacterId, rig: PlayerRig) {
    const fade = { value: 1 };
    rig.group.userData.characterId = id;
    rig.group.traverse((node) => {
      const { isMesh, material } = node as Mesh;
      if (!isMesh) return;
      for (const m of (Array.isArray(material) ? material : [material]) as Material[])
        applyDitherFade(m, fade);
    });
    const member = { rig, fade };
    members.set(id, member);
    return member;
  }
  let activeId: CharacterId = "rui";
  let active = join("rui", createPlayerRig());
  group.add(active.rig.group);

  const rig: PlayerRig = {
    group,
    get parts() {
      return active.rig.parts;
    },
    get height() {
      return active.rig.height;
    },
    get stature() {
      return active.rig.stature;
    },
    // The wardrobe holds Rui's jackets; the others keep their own clothes.
    setJacket: (colour) => members.get("rui")!.rig.setJacket?.(colour),
    dispose() {
      for (const member of members.values()) member.rig.dispose();
      group.removeFromParent();
    },
  };

  let loading: Promise<void> | undefined;
  return {
    rig,
    /** Fade of whoever is being played. */
    fade: {
      get value() {
        return active.fade.value;
      },
      set value(next: number) {
        active.fade.value = next;
      },
    },
    get activeId() {
      return activeId;
    },
    /** Builds the other two. Their art is a separate file, so boot does not wait for it. */
    load() {
      loading ??= import("../art/cast.json").then(({ default: art }) => {
        for (const id of CHARACTER_IDS) {
          if (members.has(id) || id === "rui") continue;
          const { look, stature } = castMember(id, art);
          const { rig } = join(id, createPlayerRig(look, stature));
          rig.group.visible = false;
          scene.add(rig.group);
        }
      });
      return loading;
    },
    member: (id: CharacterId) => members.get(id)?.rig,
    /** Makes `id` the played body. The one left behind stays in the scene, hidden. */
    setActive(id: CharacterId) {
      const next = members.get(id);
      if (!next || id === activeId) return;
      const body = active.rig.group;
      active.fade.value = 1;
      body.visible = false;
      scene.add(body);
      active = next;
      activeId = id;
      next.rig.group.position.set(0, 0, 0);
      next.rig.group.rotation.set(0, 0, 0);
      next.rig.group.visible = true;
      group.add(next.rig.group);
    },
  };
}

export type PlayerCast = ReturnType<typeof createPlayerCast>;
