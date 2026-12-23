import { BufferAttribute, MeshStandardMaterial, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fadeInField, lensClearance, type FieldKind } from "./field";
import { streetModel, type StreetModel } from "./street-models";
import { softwareQuality } from "../streaming/quality";

export type StreetKind = "lamp" | "street-lamp" | "bench" | "bin" | "bollard" | "kiosk";

interface Plan {
  /** Metres at which each level ends; the last one ends the piece. */
  readonly reach: readonly number[];
  readonly shadow: number;
  readonly radius: number;
  readonly middle: number;
}

const PLANS: Readonly<Record<StreetKind, Plan>> = {
  lamp: { reach: [24, 85, 600], shadow: 200, radius: 3, middle: 2.6 },
  "street-lamp": { reach: [26, 420], shadow: 150, radius: 3.2, middle: 2.7 },
  bench: { reach: [18, 55, 210], shadow: 90, radius: 1.2, middle: 0.5 },
  bin: { reach: [16, 48, 180], shadow: 90, radius: 0.8, middle: 0.6 },
  bollard: { reach: [14, 42, 160], shadow: 70, radius: 0.7, middle: 0.5 },
  kiosk: { reach: [30, 95, 700], shadow: 320, radius: 3.6, middle: 2.7 },
};

/** Marks which vertices glow after dark. */
function withLens(geometry: BufferGeometry, lit: boolean) {
  const flags = new Uint8Array(geometry.getAttribute("position").count).fill(lit ? 1 : 0);
  geometry.setAttribute("lampLens", new BufferAttribute(flags, 1));
  return geometry;
}

function streetMaterial() {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.25,
    emissive: "#ffe2ac",
    emissiveIntensity: 0,
  });
  material.name = "street-furniture";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float lampLens;\nvarying float vLampLens;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLampLens = lampLens;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vLampLens;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLampLens;",
      );
  };
  return fadeInField(material, lensClearance);
}

/** Field kinds for the installed street furniture, and the switch for its lights. */
export function streetKinds() {
  const material = streetMaterial();
  const software = softwareQuality();
  const kinds: FieldKind[] = [];
  for (const [name, plan] of Object.entries(PLANS) as [StreetKind, Plan][]) {
    const glass = streetModel(`${name}-glass` as StreetModel);
    const first = software ? 1 : 0;
    const levels = plan.reach.slice(first).flatMap((reach, index) => {
      const level = index + first;
      const body = streetModel((level ? `${name}-${level}` : name) as StreetModel);
      if (!body) return [];
      const pieces = [withLens(body, false)];
      if (glass) pieces.push(withLens(glass.clone(), true));
      const geometry = pieces.length > 1 ? mergeGeometries(pieces) : body;
      return [{ parts: [{ geometry, material }], reach }];
    });
    glass?.dispose();
    if (levels.length !== plan.reach.length - first) continue;
    kinds.push({
      name,
      levels,
      shadows: software
        ? []
        : [
            // The nearest level but one is indistinguishable once it is a shadow.
            {
              geometry: levels[Math.min(1, levels.length - 1)]!.parts[0]!.geometry,
              reach: plan.shadow,
            },
          ],
      radius: plan.radius,
      middle: plan.middle,
    });
  }
  return {
    kinds,
    /** 0 by day to 1 at night. */
    setGlow(value: number) {
      material.emissiveIntensity = 0.12 + 1.7 * Math.max(0, Math.min(1, value));
    },
  };
}
