import { Texture, type IUniform } from "three";
import { CLOUD_GLSL } from "../world/env/sky-glsl";

/**
 * Cloud shadows (R4.4). Every lit fragment follows the sun ray up to a
 * cloud deck and samples the sky's own cloud field there, so the shadows have
 * the clouds' shapes, cover and drift. The field is mapped from the deck's
 * world position (the overhead projection the dome uses), not from the
 * camera: a shadow stays where it is while the player moves through it.
 */
export const CLOUD_DECK_HEIGHT_M = 2000;
/** Metres of ground per unit of the dome's cloud projection. Mapped at the
 * deck's true height a cumulus shadow is ~700 m wide and fills any street
 * view evenly; at this scale a cloud throws a 150-300 m patch that visibly
 * crosses a square and drifts at ~3.5 m/s with the sky. */
export const CLOUD_SHADOW_SCALE_M = 700;

/** Shared by every patched material; the environment writes them each frame. */
export const CLOUD_SHADOW_UNIFORMS: {
  lisboaCloudDetail: IUniform<Texture>;
  lisboaCloudTime: IUniform<number>;
  lisboaCloudCover: IUniform<number>;
  lisboaCloudShadow: IUniform<number>;
} = {
  lisboaCloudDetail: { value: new Texture() },
  lisboaCloudTime: { value: 0 },
  lisboaCloudCover: { value: 0 },
  lisboaCloudShadow: { value: 0 },
};

/** Share of the sun a fully opaque cloud removes. Thick decks already cut
 * the beam through the sun-light transmission, so scattered cloud matters
 * most: broken cumulus throws the darkest moving shadows. */
export function cloudShadowStrength(cloudCover: number) {
  const cover = Math.min(1, Math.max(0, cloudCover));
  return 0.72 * (1 - Math.max(0, cover - 0.75) / 0.25);
}

const DECLARATIONS = /* glsl */ `
uniform sampler2D lisboaCloudDetail;
uniform float lisboaCloudTime;
uniform float lisboaCloudCover;
uniform float lisboaCloudShadow;
${CLOUD_GLSL}
float lisboaCloudShade(vec3 world, vec3 toSun) {
  if (lisboaCloudShadow <= 0.0 || toSun.y <= 0.02) return 1.0;
  vec2 deck = world.xz + toSun.xz * ((${CLOUD_DECK_HEIGHT_M.toFixed(1)} - world.y) / toSun.y);
  vec2 projected = deck / ${CLOUD_SHADOW_SCALE_M.toFixed(1)};
  return 1.0 - lisboaCloudShadow * lisboaCloudField(projected, lisboaCloudDetail, lisboaCloudTime, lisboaCloudCover).y;
}
`;

/** Insert the cloud term after `anchor` (a declaration already in the
 * fragment), and scale every directional light by it. */
export function patchCloudShadows(fragment: string, anchor: string) {
  if (!fragment.includes(anchor) || fragment.includes("vec2 lisboaCloudField(")) return fragment;
  return fragment
    .replace(anchor, anchor + "\n" + DECLARATIONS)
    .replace(
      /getDirectionalLightInfo\(([^;]*?),\s*directLight\s*\);/g,
      "getDirectionalLightInfo($1, directLight);\n\t\tdirectLight.color *= lisboaCloudLight;",
    );
}

/** Compute the cloud term once per fragment, at the top of the lights
 * chunk. `toSun` is a GLSL expression for the unit vector to the sun. */
export function addCloudLight(fragment: string, toSun: string) {
  const start = "vec3 geometryPosition = - vViewPosition;";
  if (!fragment.includes("lisboaCloudShade(")) return fragment;
  return fragment.replace(
    start,
    `${start}\nfloat lisboaCloudLight = lisboaCloudShade(cameraPosition + (-vViewPosition) * mat3(viewMatrix), ${toSun});`,
  );
}
