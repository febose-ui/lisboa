import { CanvasTexture, SRGBColorSpace } from "three";

/** All painted shop names and façades share one mipmapped canvas. */
export const storefronts = [
  ["CAFÉ  VARANDA", "#266354"],
  ["PAPEL  DE  SOL", "#8d3829"],
  ["LIVRARIA  RUA", "#224c6c"],
  ["DOCE  DA  TARDE", "#9d4835"],
  ["BICA  DO  SUL", "#874135"],
  ["PANO  CRU", "#36545f"],
  ["FOLHA  VERDE", "#31634b"],
  ["CASA  DAS  BROAS", "#8a4734"],
  ["CAFÉ  LUA  NOVA", "#274e51"],
  ["BOLSA  DE  COR", "#a24a3b"],
  ["A  LETRA  MIÚDA", "#393e57"],
  ["PÃO  DE  BAIRRO", "#855229"],
] as const;

const gold = "#e9c582",
  cream = "#faf0ce";
function paintWindow(c: CanvasRenderingContext2D, x: number, index: number) {
  const light = c.createLinearGradient(0, 125, 0, 410);
  light.addColorStop(0, "#17242b");
  light.addColorStop(0.4, "#283a38");
  light.addColorStop(1, "#b68351");
  c.fillStyle = light;
  c.fillRect(x, 121, 152, 282);
  c.fillStyle = "#151919";
  for (const shelf of [245, 318, 391]) {
    c.fillStyle = "#201e19";
    c.fillRect(x, shelf, 152, 8);
    if (index % 4 === 2) {
      let left = 4;
      for (let book = 0; book < 16; book++) {
        const w = 5 + ((book * index + shelf) % 6),
          h = 30 + ((book * 13 + shelf) % 25);
        c.fillStyle = ["#627e75", "#b7784b", "#8a433a", "#cbb988", "#c1a06f"][(shelf + book) % 5]!;
        c.fillRect(x + left, shelf - h, w - 1, h);
        c.fillStyle = gold;
        c.fillRect(x + left, shelf - h + 7, w - 1, 2);
        left += w;
      }
    } else if (index % 4 === 3) {
      for (let i = 0; i < 4; i++) {
        c.fillStyle = "#d49c51";
        c.beginPath();
        c.ellipse(x + 20 + i * 37, shelf - 12, 16, 12, -0.14, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#f1ca8c";
        c.fillRect(x + 16 + i * 37, shelf - 21, 6, 9);
      }
    } else {
      for (let i = 0; i < 6; i++) {
        c.fillStyle = ["#d9b786", "#758977", "#ceb283", "#a0553d"][(shelf + i) % 4]!;
        const h = 21 + ((index * 7 + i * 19 + shelf) % 28);
        c.fillRect(x + 7 + i * 24, shelf - h, 14, h);
        c.fillRect(x + 10 + i * 24, shelf - h - 10, 8, 11);
      }
    }
  }
  c.fillStyle = "#ffe2a6";
  c.beginPath();
  c.ellipse(x + 74, 143, 18, 8, 0, 0, Math.PI * 2);
  c.fill();
  c.save();
  c.beginPath();
  c.rect(x, 121, 152, 282);
  c.clip();
  c.fillStyle = "rgba(170,201,218,.26)";
  c.transform(1, 0, -0.42, 1, x + 20, 0);
  c.fillRect(112, 121, 41, 282);
  c.fillRect(166, 121, 12, 282);
  c.restore();
}
function shop(c: CanvasRenderingContext2D, index: number) {
  const [name, paint] = storefronts[index]!;
  c.fillStyle = paint;
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = "#0004";
  c.fillRect(8, 10, 496, 89);
  c.strokeStyle = gold;
  c.lineWidth = 2;
  c.strokeRect(15, 17, 482, 74);
  c.textAlign = "center";
  c.fillStyle = cream;
  c.font = "bold 36px Georgia, serif";
  c.fillText(name, 256, 66, 451);
  for (const x of [20, 340]) {
    paintWindow(c, x, index);
    c.strokeStyle = gold;
    c.strokeRect(x - 4, 117, 160, 290);
    c.strokeStyle = "#0005";
    c.lineWidth = 5;
    c.strokeRect(x, 430, 152, 50);
  }
  c.fillStyle = "#172626";
  c.fillRect(190, 116, 132, 396);
  c.fillStyle = "#344949";
  c.fillRect(197, 124, 118, 71);
  c.fillRect(198, 204, 116, 210);
  c.fillStyle = paint;
  c.fillRect(197, 423, 118, 74);
  c.fillStyle = cream;
  c.font = "bold 19px Georgia";
  c.fillText(String(12 + index * 3), 256, 166);
  c.fillStyle = "#eee1c6";
  c.fillRect(222, 275, 68, 31);
  c.fillStyle = paint;
  c.font = "bold 13px sans-serif";
  c.fillText("ABERTO", 256, 296);
  c.fillStyle = gold;
  c.fillRect(292, 316, 5, 74);
  c.fillStyle = "#0005";
  c.fillRect(0, 98, 512, 13);
  c.fillRect(0, 0, 512, 6);
}
function panel(c: CanvasRenderingContext2D, index: number) {
  c.fillStyle = "#e8e4ce";
  c.fillRect(0, 0, 512, 512);
  if (index < 14) {
    c.fillStyle = index === 12 ? "#2c5595" : "#28645c";
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        c.save();
        c.translate(i * 64 + 32, j * 64 + 32);
        for (let k = 0; k < 4; k++) {
          c.rotate(Math.PI / 2);
          c.beginPath();
          c.ellipse(17, 0, 14, 6, 0, 0, 2 * Math.PI);
          c.fill();
          c.fillRect(22, 22, 9, 9);
        }
        c.restore();
      }
  } else {
    c.fillStyle = index === 14 ? "#2b536e" : "#bb6742";
    c.fillRect(0, 0, 512, 512);
    c.fillStyle = "#f5ba51";
    c.beginPath();
    c.arc(207, 200, 112, 0, Math.PI * 2);
    c.fill();
    c.font = "italic bold 118px Georgia, serif";
    c.fillStyle = "#f3eddc";
    c.fillText(index === 14 ? "Maré" : "Sol!", 118, 293);
    for (let j = 0; j < 3; j++) {
      c.lineWidth = 12;
      c.strokeStyle = j % 2 ? "#7dc1b8" : "#efe0c8";
      c.beginPath();
      for (let i = 0; i < 512; i++) c.lineTo(i, 357 + 35 * j + Math.sin(i * 0.031 + j) * 18);
      c.stroke();
    }
  }
}

export function paintShops() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const c = canvas.getContext("2d")!;
  for (let i = 0; i < 16; i++) {
    c.save();
    c.translate((i % 4) * 512, Math.floor(i / 4) * 512);
    if (i < storefronts.length) shop(c, i);
    else panel(c, i);
    c.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.name = `shopfront-atlas`;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
