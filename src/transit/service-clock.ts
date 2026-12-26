export function advanceService(seconds: number, advance: (step: number) => void) {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  const elapsed = Math.min(seconds, 0.6);
  const count = Math.ceil(elapsed / 0.1);
  for (let i = 0; i < count; i++) advance(elapsed / count);
}
