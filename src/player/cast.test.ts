import { Scene } from "three";
import { expect, it } from "vitest";
import { createPlayerCast } from "./cast";
import { CHARACTERS, CHARACTER_IDS, characterById, nextCharacterId } from "./roster";

it("introduces three people in both languages", () => {
  expect(CHARACTER_IDS).toEqual(["rui", "amelia", "ines"]);
  expect(CHARACTERS.map(({ id }) => id)).toEqual(CHARACTER_IDS);
  expect(new Set(CHARACTERS.map(({ accent }) => accent)).size).toBe(3);
  for (const { role, bio } of CHARACTERS)
    for (const text of [role, bio]) {
      expect(text.en.length).toBeGreaterThan(5);
      expect(text["pt-PT"]).not.toBe(text.en);
    }
  expect(characterById("ines")?.name).toBe("Inês");
  expect(characterById("nobody")).toBeUndefined();
  expect(nextCharacterId("ines")).toBe("rui");
  expect(nextCharacterId("rui", -1)).toBe("ines");
});

it("hands one rig from body to body and fades only the one being played", async () => {
  const scene = new Scene();
  const cast = createPlayerCast(scene);
  const { rig } = cast;
  const ruiHips = rig.parts.hips;
  expect(cast.member("amelia")).toBeUndefined();
  cast.setActive("amelia"); // Not built yet: stay with Rui.
  expect(cast.activeId).toBe("rui");
  await cast.load();
  cast.fade.value = 0.3;
  cast.setActive("amelia");
  expect(rig.parts.hips).not.toBe(ruiHips);
  expect(rig.parts.hips).toBe(cast.member("amelia")!.parts.hips);
  expect(rig.height).toBeLessThan(1.8);
  expect(cast.fade.value).toBe(1);
  expect(rig.group.children).toEqual([cast.member("amelia")!.group]);
  // Rui is still in the scene, hidden until he is placed as a bystander.
  expect(cast.member("rui")!.group.parent).toBe(scene);
  expect(cast.member("rui")!.group.visible).toBe(false);
  cast.setActive("rui");
  expect(rig.parts.hips).toBe(ruiHips);
  expect(cast.fade.value).toBe(1);
  rig.dispose();
});
