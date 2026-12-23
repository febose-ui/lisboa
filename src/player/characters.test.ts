import { describe, expect, it } from "vitest";
import { createCharacterRig } from "./characters";
import { CHARACTERS, CHARACTER_IDS, characterById, nextCharacterId } from "./roster";

function namesIn(root: { traverse(callback: (part: { name: string }) => void): void }): string[] {
  const names: string[] = [];
  root.traverse((part) => {
    if (part.name) names.push(part.name);
  });
  return names;
}

describe("Lisbon character roster", () => {
  it("defines three original characters with EN and pt-PT names and bios", () => {
    expect(CHARACTERS).toHaveLength(3);
    expect(CHARACTER_IDS).toEqual(["rui", "amelia", "ines"]);
    expect(new Set(CHARACTERS.map((character) => character.id)).size).toBe(3);
    expect(new Set(CHARACTERS.map((character) => character.name)).size).toBe(3);
    expect(new Set(CHARACTERS.map((character) => character.accent)).size).toBe(3);
    for (const character of CHARACTERS) {
      expect(character.name.length).toBeGreaterThan(1);
      expect(character.role.en.length).toBeGreaterThan(2);
      expect(character.role["pt-PT"].length).toBeGreaterThan(2);
      expect(character.bio.en.length).toBeGreaterThan(10);
      expect(character.bio["pt-PT"].length).toBeGreaterThan(10);
      expect(character.role.en).not.toBe(character.role["pt-PT"]);
      expect(character.bio.en).not.toBe(character.bio["pt-PT"]);
    }
    expect(characterById("amelia")?.name).toBe("Amélia");
    expect(characterById("ines")?.name).toBe("Inês");
    expect(characterById("nobody")).toBeUndefined();
  });

  it("cycles in wheel order and wraps around", () => {
    expect(nextCharacterId("rui")).toBe("amelia");
    expect(nextCharacterId("amelia")).toBe("ines");
    expect(nextCharacterId("ines")).toBe("rui");
    expect(nextCharacterId("rui", -1)).toBe("ines");
  });

  it("builds a distinct rig for each character with original accessories", () => {
    const rui = createCharacterRig("rui");
    const amelia = createCharacterRig("amelia");
    const ines = createCharacterRig("ines");
    for (const rig of [rui, amelia, ines]) {
      expect(rig.height).toBe(1.8);
      expect(rig.parts.hips.parent).toBe(rig.group);
      expect(rig.parts.leftLeg.parent).toBe(rig.parts.hips);
      expect(rig.parts.rightForearm).toBeDefined();
    }
    expect(rui.group.name).toBe("lisboa-player");
    expect(amelia.group.name).toBe("lisboa-player");
    expect(ines.group.name).toBe("lisboa-player");
    expect(rui.group.userData.characterId).toBe("rui");
    expect(amelia.group.userData.characterId).toBe("amelia");
    expect(ines.group.userData.characterId).toBe("ines");
    expect(namesIn(amelia.group)).toContain("tram-cap");
    expect(namesIn(ines.group)).toContain("fado-carnation");
    expect(namesIn(rui.group)).not.toContain("tram-cap");
    expect(namesIn(rui.group)).not.toContain("fado-carnation");
    rui.dispose();
    amelia.dispose();
    ines.dispose();
  });
});
