import { ShaderChunk } from "three";

export interface StreamHaze {
  /** View depth where the closing haze starts, in metres. */
  readonly start: number;
  /** View depth where the world is fully hidden, in metres. */
  readonly end: number;
}

/**
 * Define this on a material that is not streamed in tiles, such as the bridge.
 * It has no cut edge to hide, so it stays visible across the river.
 */
export const FAR_SEEN = "FAR_SEEN";

const original = ShaderChunk.fog_fragment;

/**
 * Close the haze in front of the streaming limit, so tiles never show a cut
 * edge against the sky and never pop into view. The exponential fog alone is
 * either too thin to hide the edge or too thick for the middle distance.
 *
 * Applies to every built-in material compiled afterwards; pass nothing to
 * restore the stock fog.
 */
export function installStreamHaze(haze?: StreamHaze): void {
  ShaderChunk.fog_fragment = haze
    ? original.replace(
        "gl_FragColor.rgb = mix(",
        `#ifdef ${FAR_SEEN}
	fogFactor *= .72;
	#else
	fogFactor = max( fogFactor, smoothstep( ${haze.start.toFixed(1)}, ${haze.end.toFixed(1)}, vFogDepth ) );
	#endif
	gl_FragColor.rgb = mix(`,
      )
    : original;
}
