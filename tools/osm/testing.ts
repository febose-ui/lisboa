import type { GeoRaster } from "../dem/geotiff";

/** Deterministic synthetic DEM covering the contract bbox for offline tests. */
export function syntheticRaster(): GeoRaster {
  const cell = 0.0005;
  const minLon = -9.27;
  const maxLat = 38.8;
  const width = 340;
  const height = 260;
  const values = new Float32Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const lat = maxLat - (row + 0.5) * cell;
    for (let column = 0; column < width; column += 1) {
      const lon = minLon + (column + 0.5) * cell;
      const northness = (lat - 38.68) / 0.1;
      const ripple = Math.sin((lon + 9.25) * 41) * Math.cos((lat - 38.68) * 57);
      values[row * width + column] = 35 + northness * 70 + ripple * 12;
    }
  }
  return {
    minLon,
    maxLon: minLon + width * cell,
    minLat: maxLat - height * cell,
    maxLat,
    width,
    height,
    cellSizeLon: cell,
    cellSizeLat: cell,
    values,
    noData: null,
  };
}
