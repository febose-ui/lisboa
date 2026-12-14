/**
 * Policy and pure maths for the R12.5 motion blur (see motion-blur.ts).
 */

export const MOTION_BLUR = {
  /** Tile edge in scene pixels for the tile-max velocity grid. */
  tile: 16,
  /** Gather taps along the dominant neighbourhood velocity. */
  samples: 10,
  /** Longest blur, as a fraction of the scene buffer width. */
  maxFraction: 0.025,
  /** Shorter blurs than this many pixels pass the image through untouched. */
  minPixels: 0.5,
  /** Frame interval the preset strength is defined at (a 60 Hz shutter). */
  referenceSeconds: 1 / 60,
} as const;

export interface MotionBlurContext {
  /** GRAPHICS_PRESETS[preset].motionBlur: 0 turns it off for the preset. */
  readonly presetStrength: number;
  /** The player's Settings toggle. */
  readonly enabled: boolean;
  /** Reduce motion in Settings or prefers-reduced-motion. */
  readonly reducedMotion: boolean;
  /** Only driving blurs; on foot, transit and menus stay sharp. */
  readonly driving: boolean;
}

/** Shutter fraction to apply this frame; 0 disables the pass. */
export function motionBlurStrength(context: MotionBlurContext) {
  if (!context.enabled || context.reducedMotion || !context.driving) return 0;
  return Math.max(0, Math.min(1, context.presetStrength));
}

/**
 * Scale from one frame's screen motion to the blur length. The strength is a
 * fraction of a 60 Hz frame, so a faster frame rate does not shorten the blur
 * and a hitch does not smear the whole screen.
 */
export function shutterScale(strength: number, frameSeconds: number) {
  if (!(strength > 0) || !Number.isFinite(frameSeconds) || frameSeconds <= 0) return 0;
  const ratio = MOTION_BLUR.referenceSeconds / frameSeconds;
  return strength * Math.max(0.5, Math.min(2, ratio));
}

/** Tile grid size for a scene buffer. */
export function tileGrid(width: number, height: number, tile: number = MOTION_BLUR.tile) {
  return [Math.max(1, Math.ceil(width / tile)), Math.max(1, Math.ceil(height / tile))] as const;
}

/** Longest blur in scene pixels for a buffer `width` wide. */
export function maxBlurPixels(width: number) {
  return Math.max(4, Math.round(width * MOTION_BLUR.maxFraction));
}

/** Clamp a pixel velocity to `limit` while keeping its direction. */
export function clampVelocity(x: number, y: number, limit: number): [number, number] {
  const length = Math.hypot(x, y);
  if (length <= limit || length === 0) return [x, y];
  const scale = limit / length;
  return [x * scale, y * scale];
}
