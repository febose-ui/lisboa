import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
} from "three";
import colourUrl from "../assets/facades/colour.png?url";
import masksUrl from "../assets/facades/masks.png?url";
import reliefUrl from "../assets/facades/relief.png?url";
import { CELLS } from "../world/buildings";

const SIZE = 256;
const COLUMNS = 8;

function array(size: number, pixels: Uint8Array<ArrayBuffer>, colour: boolean) {
  const texture = new DataArrayTexture(pixels, size, size, CELLS.length);
  texture.format = RGBAFormat;
  if (colour) texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  // Azulejos and roof tiles repeat; windows stay inside their cell.
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

async function pixelsOf(url: string): Promise<Uint8ClampedArray> {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

export interface FacadeAtlas {
  /** Colour with baked occlusion; alpha marks what takes the building's paint. */
  readonly colour: { value: DataArrayTexture };
  /** Outward normal across and up, glass, joinery. */
  readonly relief: { value: DataArrayTexture };
}

/**
 * The facade cells baked by `tools/blender/facades.py`, one texture layer each so
 * mipmaps never mix neighbours. Walls stay plain until the images arrive.
 */
export function loadFacadeAtlas(): FacadeAtlas {
  const blank = CELLS.length * 4;
  const atlas: FacadeAtlas = {
    colour: { value: array(1, new Uint8Array(blank).fill(255), true) },
    relief: {
      value: array(
        1,
        new Uint8Array(blank).map((_, i) => (i % 4 < 2 ? 128 : 0)),
        false,
      ),
    },
  };
  if (typeof document === "undefined") return atlas;
  void Promise.all([colourUrl, reliefUrl, masksUrl].map(pixelsOf))
    .then(([colour, relief, masks]) => {
      const layer = SIZE * SIZE * 4;
      const first = new Uint8Array(layer * CELLS.length);
      const second = new Uint8Array(layer * CELLS.length);
      const stride = SIZE * COLUMNS;
      for (let cell = 0; cell < CELLS.length; cell++) {
        const left = (cell % COLUMNS) * SIZE;
        const top = Math.floor(cell / COLUMNS) * SIZE;
        for (let y = 0; y < SIZE; y++) {
          let from = ((top + y) * stride + left) * 4;
          // Images start at the top, textures at the bottom.
          let to = cell * layer + (SIZE - 1 - y) * SIZE * 4;
          for (let x = 0; x < SIZE; x++, from += 4, to += 4) {
            first[to] = colour![from]!;
            first[to + 1] = colour![from + 1]!;
            first[to + 2] = colour![from + 2]!;
            first[to + 3] = masks![from]!;
            second[to] = relief![from]!;
            second[to + 1] = relief![from + 1]!;
            second[to + 2] = relief![from + 2]!;
            second[to + 3] = masks![from + 1]!;
          }
        }
      }
      const old = [atlas.colour.value, atlas.relief.value];
      atlas.colour.value = array(SIZE, first, true);
      atlas.relief.value = array(SIZE, second, false);
      for (const texture of old) texture.dispose();
    })
    .catch((error: unknown) => console.warn("The facade atlas was skipped", error));
  return atlas;
}
