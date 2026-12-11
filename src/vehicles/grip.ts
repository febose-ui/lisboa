export function asphaltGrip(wetness: number): number {
  return 1 - wetness * 0.19;
}

export function surfaceGrip(
  weights: { readonly asphalt: number; readonly calcada: number },
  wetness: number,
): number {
  const stone = 0.9 - wetness * 0.42;
  const loose = 0.72 - wetness * 0.17;
  return (
    weights.asphalt * asphaltGrip(wetness) +
    weights.calcada * stone +
    (1 - weights.asphalt - weights.calcada) * loose
  );
}
