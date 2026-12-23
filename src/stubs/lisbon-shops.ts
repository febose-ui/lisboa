import { CanvasTexture, SRGBColorSpace } from "three";
import { TRADES as trades, type Trade } from "../world/buildings";

// Original shop art. One shared atlas for every street.
export const shopPaint = [0x204640, 0x793d2f, 0x254058, 0x5c6645];

/** Stocks one 112 px shelf whose top edge is at y, in the shop's own trade. */
function displayGoods(
  c: CanvasRenderingContext2D,
  trade: Trade,
  x: number,
  y: number,
  random: () => number,
) {
  const pick = (colors: readonly string[]) => colors[Math.floor(random() * colors.length)]!;
  function box(left: number, w: number, h: number, fill: string, lift = 0) {
    c.fillStyle = fill;
    c.fillRect(x + left, y - lift - h, w, h);
  }
  function oval(left: number, lift: number, rx: number, ry: number, fill: string) {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x + left, y - lift, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  }
  function bottle(left: number, fill: string) {
    box(left, 6, 13, fill);
    box(left + 2, 2, 5, fill, 13);
    box(left, 6, 4, "#e6d9b4", 4);
  }
  switch (trade) {
    case "PASTELARIA":
    case "CAFÉ":
      // Custard tarts on trays, with cups beside them in the café.
      for (let j = 0; j < 8; j++) {
        if (trade === "CAFÉ" && j % 2) {
          box(j * 13 + 6, 8, 7, "#f2ead8");
          box(j * 13 + 14, 2, 4, "#f2ead8", 2);
        } else {
          box(j * 13 + 5, 10, 4, "#c98a3d");
          oval(j * 13 + 10, 5, 5, 2.4, "#f3c552");
          oval(j * 13 + 11, 5, 1.6, 0.9, "#6e3a18");
        }
      }
      break;
    case "PADARIA":
      for (let j = 0; j < 6; j++) {
        const crust = pick(["#b9773a", "#cf9450", "#a5622c"]);
        oval(j * 18 + 11, 5, 8, 5.5, crust);
        for (const cut of [-3, 1]) box(j * 18 + 11 + cut, 1.5, 5, "#efd3a0", 5);
      }
      break;
    case "LIVRARIA":
    case "PAPELARIA":
      for (let j = 0; j < 14; j++)
        box(j * 8 + 1, 6, 13 + random() * 8, pick(["#8c3b32", "#2f5568", "#d0b071", "#4b624d"]));
      break;
    case "FLORES":
      for (let j = 0; j < 7; j++) {
        box(j * 16 + 4, 8, 7, "#a9603f");
        box(j * 16 + 7, 2, 8, "#5c8a4a", 7);
        const petal = pick(["#e0566b", "#f1c84c", "#f3ece2", "#b06ac0"]);
        for (const [dx, dy] of [
          [0, 17],
          [-4, 14],
          [4, 14],
        ] as const)
          oval(j * 16 + 8 + dx, dy, 3.2, 3.2, petal);
      }
      break;
    case "TABERNA":
    case "RESTAURANTE":
      for (let j = 0; j < 10; j++) bottle(j * 11 + 2, pick(["#35553a", "#5d2230", "#a87b35"]));
      break;
    case "AZULEJOS":
      for (let j = 0; j < 5; j++) {
        box(j * 22 + 3, 18, 18, "#eef1ee", 1);
        c.strokeStyle = "#2f5f9e";
        c.lineWidth = 2;
        c.strokeRect(x + j * 22 + 5, y - 17, 14, 14);
        oval(j * 22 + 12, 10, 4, 4, "#2f5f9e");
        oval(j * 22 + 12, 10, 1.6, 1.6, "#f0c659");
      }
      break;
    case "MERCEARIA":
      // Fruit crates and tins.
      for (let j = 0; j < 4; j++) {
        const fruit = pick(["#e08a2c", "#c23c30", "#8fae45", "#ecc94b"]);
        for (let k = 0; k < 4; k++) oval(j * 28 + 6 + k * 5, 9, 3, 3, fruit);
        box(j * 28 + 2, 23, 7, "#a07a4c");
      }
      break;
    case "ÓPTICA":
      for (let j = 0; j < 4; j++) {
        c.strokeStyle = pick(["#1d1b1a", "#8a4b2a", "#d8c38a"]);
        c.lineWidth = 2;
        for (const side of [0, 11]) {
          c.beginPath();
          c.arc(x + j * 28 + 9 + side, y - 8, 4.5, 0, Math.PI * 2);
          c.stroke();
        }
      }
      break;
    case "FARMÁCIA":
      for (let j = 0; j < 8; j++) {
        box(j * 14 + 2, 10, 14, "#f0f3ee");
        box(j * 14 + 6, 2, 8, "#2f8f57", 3);
        box(j * 14 + 3, 8, 2, "#2f8f57", 6);
      }
      break;
    case "SAPATARIA":
      for (let j = 0; j < 5; j++) {
        const leather = pick(["#3a231a", "#7a4a2b", "#15171a", "#8f2f2a"]);
        for (const pair of [0, 9]) {
          oval(j * 22 + 6 + pair, 3, 4, 2.6, leather);
          box(j * 22 + 7 + pair, 4, 6, leather, 2);
        }
      }
      break;
    case "ALFAIATE":
      for (let j = 0; j < 4; j++) {
        const cloth = pick(["#2b3444", "#5a5148", "#7d2f33", "#c9bfa8"]);
        oval(j * 28 + 14, 24, 3, 3.6, "#c9a98b");
        box(j * 28 + 6, 16, 18, cloth, 3);
        box(j * 28 + 13, 2, 14, "#efe9dc", 7);
      }
      break;
    case "TABACARIA":
      for (let j = 0; j < 9; j++)
        box(j * 12 + 2, 9, 6 + (j % 3) * 4, pick(["#a4382e", "#d8b15c", "#2f4f6b", "#e8e2d2"]));
      break;
    case "GELADOS":
      for (let j = 0; j < 6; j++) {
        oval(j * 18 + 11, 8, 7, 6, pick(["#f4b6c2", "#fbf0d2", "#8b5a3c", "#a9d6b0", "#f2d264"]));
        box(j * 18 + 3, 16, 7, "#cfd6d8");
      }
      break;
    case "MODA":
      for (let j = 0; j < 5; j++) {
        const cloth = pick(["#c94f5d", "#e8e2d6", "#2f3b52", "#d9a441", "#5f7f6b"]);
        box(j * 22 + 10, 2, 24, "#8d8a84");
        box(j * 22 + 4, 14, 10, cloth, 13);
        box(j * 22 + 6, 10, 11, pick(["#23262d", "#6b5a48", "#d8d2c4"]), 2);
      }
      break;
    case "BANCO":
    case "HOTEL":
      // Posters, or a reception desk with lamps.
      for (let j = 0; j < 3; j++) {
        box(j * 37 + 4, 28, 20, trade === "BANCO" ? "#eef1f3" : "#8a6a45");
        box(j * 37 + 7, 22, 6, pick(["#3f78a8", "#c9803a", "#4b8a63"]), 11);
        if (trade === "BANCO") for (const line of [3, 6]) box(j * 37 + 7, 18, 1.4, "#8b949b", line);
        else oval(j * 37 + 18, 24, 5, 3, "#ffe2a0");
      }
      break;
    case "CABELEIREIRO":
      for (let j = 0; j < 4; j++) {
        box(j * 28 + 6, 14, 20, "#d9e2e6", 3);
        box(j * 28 + 8, 10, 15, "#9fb3bd", 5);
        box(j * 28 + 3, 20, 3, "#3a3432");
      }
      break;
    case "TELEMÓVEIS":
      for (let j = 0; j < 8; j++) {
        box(j * 14 + 3, 8, 15, "#15181c", 2);
        box(j * 14 + 4, 6, 12, pick(["#4aa3d8", "#d85a8a", "#7ac07a", "#e8c24a"]), 3.5);
      }
      break;
    case "SUPERMERCADO":
      for (let j = 0; j < 12; j++)
        box(
          j * 9 + 2,
          7,
          9 + random() * 11,
          pick(["#d63b32", "#f0c03a", "#3f8f4a", "#e9e6dd", "#3a6fb0"]),
        );
      break;
    case "DECORAÇÃO":
      for (let j = 0; j < 3; j++) {
        box(j * 37 + 4, 26, 8, pick(["#7f8f86", "#b8835a", "#506277"]), 3);
        box(j * 37 + 6, 22, 7, pick(["#a9b5a8", "#d0a27c", "#7d8fa5"]), 9);
        box(j * 37 + 31, 2, 20, "#3a3432");
        oval(j * 37 + 32, 22, 5, 3, "#f6e2b0");
      }
      break;
    case "DESPORTO":
      for (let j = 0; j < 5; j++) {
        oval(j * 22 + 11, 9, 7, 7, pick(["#e8e4da", "#d96a2c", "#3f7fbf", "#d9d04a"]));
        oval(j * 22 + 11, 9, 2.4, 2.4, "#24272b");
      }
      break;
  }
}

/** Trades an unmapped shopfront may have. The atlas holds `TRADES`, four to a row. */
export const SHOP_COUNT = trades.length;
export const SHOP_ROWS = trades.length / 4;
/** Share of each square that the sign takes, at the top. */
export const SIGN_SHARE = 0.2;

/**
 * Shop interiors and signboards. The timber or aluminium front round them is a
 * modelled part (`tools/blender/facades.py`), so nothing here draws frames.
 */
export function shopAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256 * SHOP_ROWS;
  const c = canvas.getContext("2d")!;
  let seed = 762;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function rect(x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  }
  const sign = 256 * SIGN_SHARE;
  for (let i = 0; i < trades.length; i++) {
    const trade = trades[i]!;
    c.save();
    c.translate((i % 4) * 256, Math.floor(i / 4) * 256);
    c.beginPath();
    c.rect(0, 0, 256, 256);
    c.clip();
    const paint = "#" + shopPaint[i % 4]!.toString(16).padStart(6, "0");
    rect(0, 0, 256, sign, paint);
    rect(8, 6, 240, 1, "#d6b77d");
    rect(8, sign - 8, 240, 1, "#d6b77d");
    c.textAlign = "center";
    c.fillStyle = "#f3e3ba";
    c.font = "bold 23px Georgia";
    c.letterSpacing = "3px";
    c.fillText(trade, 129, sign / 2 + 8, 224);

    const back = c.createLinearGradient(0, sign, 0, 256);
    back.addColorStop(0, "#4a4038");
    back.addColorStop(0.45, "#6d5741");
    back.addColorStop(1, "#241d19");
    rect(0, sign, 256, 256 - sign, back);
    // Shelving on the rear wall, out of focus behind the window display.
    for (let row = 0; row < 3; row++) {
      rect(14, 92 + row * 26, 228, 2, "#2c211a");
      for (let x = 18; x < 236; x += 7 + random() * 6)
        rect(
          x,
          92 + row * 26 - 6 - random() * 11,
          5,
          14,
          `hsl(${20 + random() * 40} 25% ${24 + random() * 22}%)`,
        );
    }
    for (const lx of i % 2 ? [54, 128, 202] : [70, 186]) {
      rect(lx, sign, 1, 18, "#1c1510");
      const light = c.createRadialGradient(lx, sign + 21, 1, lx, sign + 21, 34);
      light.addColorStop(0, "#ffefc0");
      light.addColorStop(1, "#ffaf3e00");
      rect(lx - 36, sign, 72, 60, light);
      rect(lx - 6, sign + 17, 12, 4, "#fff5cf");
    }
    for (const side of [0, 1]) {
      const x = 10 + side * 124;
      for (let row = 0; row < 2; row++) {
        const y = 208 + row * 32;
        rect(x, y, 112, 4, "#33241b");
        displayGoods(c, trade, x, y, random);
      }
    }
    c.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
