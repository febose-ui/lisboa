/**
 * Scales a view-space position towards the lens. The picture does not move,
 * only the depth test does, so a flat strip shows over a bumpy street.
 */
export const LIFT_GLSL = /* glsl */ `
  vec3 liftToLens(vec3 view, float metres) {
    float away = max(1., length(view));
    return view * (1. - min(.5, metres * (1. + .04 * away) / away));
  }
`;
