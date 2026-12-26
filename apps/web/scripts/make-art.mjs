// Draws the bundled pixel art into public/assets: node scripts/make-art.mjs
// One tile is 16 art pixels, doubled to the 32 px used on screen. Avatars are sheets
// of 3 walk frames (stride, stand, stride) by 4 directions (down, left, right, up).
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const TILE = 16;
const SCALE = 2;
const out = new URL("../public/assets/", import.meta.url);
const seed = JSON.parse(
  readFileSync(new URL("../../../backend/cmd/palsctl/seed.json", import.meta.url), "utf8"),
);

class Art {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
  }
  dot(x, y, hex) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const n = parseInt(hex.slice(1), 16);
    this.px.set([n >> 16, (n >> 8) & 255, n & 255, 255], (y * this.w + x) * 4);
  }
  rect(x, y, w, h, hex) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, hex);
  }
  /** Rectangle with an outline and its corner pixels removed. */
  box(x, y, w, h, fill, line) {
    this.rect(x + 1, y, w - 2, h, line);
    this.rect(x, y + 1, w, h - 2, line);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }
  blob(cx, cy, rx, ry, hex) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) this.dot(x, y, hex);
  }
  paste(src, x, y, step = 1) {
    for (let j = 0; j < src.h; j += step)
      for (let i = 0; i < src.w; i += step) {
        const p = (j * src.w + i) * 4;
        if (!src.px[p + 3]) continue;
        const tx = x + i / step;
        const ty = y + j / step;
        if (tx < this.w && ty < this.h) this.px.set(src.px.subarray(p, p + 4), (ty * this.w + tx) * 4);
      }
  }
  png(scale) {
    const w = this.w * scale;
    const h = this.h * scale;
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const from = (Math.floor(y / scale) * this.w + Math.floor(x / scale)) * 4;
        raw.set(this.px.subarray(from, from + 4), y * (w * 4 + 1) + 1 + x * 4);
      }
    const chunk = (type, data) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const size = Buffer.alloc(4);
      const sum = Buffer.alloc(4);
      size.writeUInt32BE(data.length);
      sum.writeUInt32BE(crc32(body));
      return Buffer.concat([size, body, sum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(w, 0);
    header.writeUInt32BE(h, 4);
    header.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(raw, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
  save(path, scale = SCALE) {
    const file = new URL(path, out);
    mkdirSync(new URL(".", file), { recursive: true });
    writeFileSync(file, this.png(scale));
  }
}

const INK = "#1d2b3a";
const WOOD = "#b9784a";
const WOOD_LIGHT = "#d79a63";
const WOOD_DARK = "#8a5236";
const LEAF = "#3f9b63";
const LEAF_LIGHT = "#6cc47c";
const LEAF_DARK = "#2a6f52";

const draw = {
  wall(a) {
    a.rect(0, 0, 16, 16, "#5c6f8f");
    a.rect(0, 0, 16, 9, "#8b9dbb");
    a.rect(0, 0, 16, 1, "#aebdd4");
    a.rect(0, 9, 16, 1, "#43536f");
    a.rect(0, 13, 16, 1, "#4d5f7e");
    a.rect(5, 10, 1, 3, "#4d5f7e");
    a.rect(12, 14, 1, 2, "#4d5f7e");
  },
  hedge(a) {
    a.rect(0, 0, 16, 16, LEAF_DARK);
    a.rect(0, 0, 16, 11, LEAF);
    for (const [x, y] of [[2, 2], [7, 1], [12, 3], [4, 6], [10, 7], [14, 8], [0, 8]]) a.rect(x, y, 2, 1, LEAF_LIGHT);
    for (const [x, y] of [[5, 4], [9, 4], [1, 5], [13, 6], [6, 9]]) a.rect(x, y, 2, 1, LEAF_DARK);
  },
  desk(a) {
    a.rect(3, 9, 2, 6, WOOD_DARK);
    a.rect(27, 9, 2, 6, WOOD_DARK);
    a.box(1, 4, 30, 8, WOOD_LIGHT, INK);
    a.rect(2, 9, 28, 2, WOOD);
    a.box(10, 0, 11, 8, "#bfe6e8", INK);
    a.rect(12, 2, 5, 1, "#ffffff");
    a.rect(12, 4, 7, 1, "#5fa9b8");
    a.rect(14, 8, 3, 1, INK);
    a.rect(24, 5, 3, 3, "#f4776b");
  },
  plant(a) {
    a.blob(8, 6, 6.5, 6, LEAF_DARK);
    a.blob(8, 5, 5.5, 5, LEAF);
    for (const [x, y] of [[5, 3], [9, 2], [7, 6], [11, 5]]) a.rect(x, y, 2, 1, LEAF_LIGHT);
    a.box(4, 10, 8, 6, "#e58a4e", INK);
    a.rect(5, 11, 6, 1, "#f7b07a");
  },
  sofa(a) {
    a.box(1, 1, 30, 13, "#e2657a", INK);
    a.rect(2, 2, 28, 4, "#f08a97");
    a.rect(6, 7, 9, 4, "#f7a8ae");
    a.rect(17, 7, 9, 4, "#f7a8ae");
    a.rect(2, 6, 3, 7, "#c94b66");
    a.rect(27, 6, 3, 7, "#c94b66");
    a.rect(4, 14, 2, 2, INK);
    a.rect(26, 14, 2, 2, INK);
  },
  bookshelf(a) {
    a.box(0, 0, 32, 16, WOOD_DARK, INK);
    a.rect(2, 2, 28, 5, "#5a3426");
    a.rect(2, 9, 28, 5, "#5a3426");
    const spines = ["#f4776b", "#ffcf56", "#5fb7c4", "#f7f3e8", "#6cc47c", "#a78bd0"];
    for (let i = 0; i < 13; i++) {
      a.rect(2 + i * 2, 3 - (i % 3 === 0 ? 1 : 0), 2, 4 + (i % 3 === 0 ? 1 : 0), spines[(i * 5) % 6]);
      if (i !== 6 && i !== 7) a.rect(3 + i * 2, 10, 2, 4, spines[(i * 7 + 2) % 6]);
    }
  },
  table(a) {
    a.rect(6, 24, 3, 7, WOOD_DARK);
    a.rect(23, 24, 3, 7, WOOD_DARK);
    a.blob(16, 15, 15, 12, INK);
    a.blob(16, 15, 14, 11, WOOD_LIGHT);
    a.blob(16, 14, 11, 8, "#e6b07c");
    a.blob(11, 12, 3, 2.5, "#ffffff");
    a.blob(11, 12, 1.6, 1.4, "#7a4a34");
    a.box(17, 13, 8, 6, "#f7f3e8", "#9aa7b8");
  },
  lamp(a) {
    a.rect(7, 6, 2, 8, INK);
    a.rect(4, 14, 8, 2, INK);
    a.box(2, 0, 12, 7, "#ffcf56", INK);
    a.rect(4, 1, 7, 2, "#fff0b8");
  },
  rug(a) {
    a.box(1, 1, a.w - 2, a.h - 2, "#3c7f96", "#2b6079");
    a.rect(4, 4, a.w - 8, a.h - 8, "#8fd0d0");
    a.rect(6, 6, a.w - 12, a.h - 12, "#3c7f96");
    for (let y = 10; y < a.h - 9; y += 7)
      for (let x = 11; x < a.w - 10; x += 8) {
        a.rect(x, y - 1, 1, 3, "#ffcf56");
        a.rect(x - 1, y, 3, 1, "#ffcf56");
      }
  },
  tree(a) {
    a.box(12, 20, 8, 11, WOOD, INK);
    a.blob(16, 13, 15, 13, INK);
    a.blob(16, 13, 14, 12, LEAF_DARK);
    a.blob(15, 11, 12, 9.5, LEAF);
    for (const [x, y] of [[8, 6], [14, 4], [19, 8], [10, 12], [16, 13], [22, 12], [6, 10]]) a.rect(x, y, 3, 2, LEAF_LIGHT);
    for (const [x, y] of [[9, 17], [20, 16]]) a.rect(x, y, 2, 2, "#f4776b");
  },
  pond(a) {
    a.blob(a.w / 2, a.h / 2, a.w / 2 - 1, a.h / 2 - 1, "#c9b48a");
    a.blob(a.w / 2, a.h / 2, a.w / 2 - 3, a.h / 2 - 3, "#3f93b5");
    a.blob(a.w / 2, a.h / 2 - 1, a.w / 2 - 6, a.h / 2 - 6, "#62b5cf");
    for (const [x, y] of [[18, 14], [36, 30], [26, 37], [44, 18]]) a.rect(x, y, 6, 1, "#c4eaf0");
    a.blob(18, 28, 4, 3, LEAF_DARK);
    a.blob(18, 27, 3.5, 2.5, LEAF_LIGHT);
    a.rect(18, 26, 2, 2, "#f7a8ae");
  },
  flowers(a) {
    for (const [x, y, c] of [[3, 4, "#f4776b"], [10, 2, "#ffcf56"], [7, 10, "#ffffff"], [13, 11, "#f4776b"], [2, 13, "#ffcf56"]]) {
      a.rect(x, y + 2, 1, 2, LEAF_DARK);
      a.rect(x - 1, y, 3, 1, c);
      a.rect(x, y - 1, 1, 3, c);
      a.dot(x, y, "#d9792f");
    }
  },
  path(a) {
    a.box(1, 1, 8, 7, "#cfc7b4", "#a39a86");
    a.box(10, 2, 6, 6, "#ddd6c5", "#a39a86");
    a.box(0, 9, 7, 6, "#ddd6c5", "#a39a86");
    a.box(8, 9, 8, 7, "#cfc7b4", "#a39a86");
  },
  bench(a) {
    a.rect(3, 9, 2, 6, INK);
    a.rect(27, 9, 2, 6, INK);
    a.box(1, 1, 30, 5, WOOD_LIGHT, WOOD_DARK);
    a.box(1, 7, 30, 5, WOOD, WOOD_DARK);
  },
};

const people = {
  fern: { skin: "#f2c49b", hair: "#2f6b50", top: "#ffcf56", legs: "#3b4a6b", style: "long" },
  juno: { skin: "#8d5a3c", hair: "#2a1d2e", top: "#f4776b", legs: "#46587c", style: "puff" },
  moss: { skin: "#d99b6c", hair: "#6b3f2a", top: "#5fb7c4", legs: "#4a3b34", style: "short" },
  pip: { skin: "#fadbc0", hair: "#e8823f", top: "#8a6fc0", legs: "#2f4058", style: "cap" },
  wren: { skin: "#5f3b2a", hair: "#efe6d2", top: "#4fa06a", legs: "#38405c", style: "short" },
  otis: { skin: "#eab58a", hair: "#4a5568", top: "#f7f3e8", legs: "#b4533f", style: "beard" },
};

function person({ skin, hair, top, legs, style }) {
  const sheet = new Art(48, 96);
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 3; col++) {
      const a = new Art(16, 24);
      const stride = col - 1;
      const side = row === 1 || row === 2;
      const bob = stride ? 1 : 0;
      // Legs
      if (side) {
        a.rect(6 - (stride ? 2 : 0), 19, 3, 4, legs);
        a.rect(7 + (stride ? 2 : 0), 19, 3, 4, legs);
        a.rect(6 - (stride ? 2 : 0), 22, 3, 1, INK);
        a.rect(7 + (stride ? 2 : 0), 22, 3, 1, INK);
      } else {
        a.rect(5, 19, 3, stride === -1 ? 3 : 4, legs);
        a.rect(8, 19, 3, stride === 1 ? 3 : 4, legs);
        a.rect(5, stride === -1 ? 21 : 22, 3, 1, INK);
        a.rect(8, stride === 1 ? 21 : 22, 3, 1, INK);
      }
      // Body and arms
      a.box(side ? 4 : 3, 12 - bob, side ? 8 : 10, 9, top, INK);
      if (side) a.rect(7, 14 - bob, 2, 5, skin);
      else {
        a.rect(3, 14 - bob, 1, 4, skin);
        a.rect(12, 14 - bob, 1, 4, skin);
      }
      // Head
      const y = 2 - bob;
      a.box(2, y, 12, 12, skin, INK);
      if (row === 3) a.rect(3, y + 1, 10, 9, hair);
      else {
        a.rect(3, y + 1, 10, 3, hair);
        a.rect(3, y + 4, 1, 3, hair);
        if (side) a.rect(4, y + 4, 4, 5, hair);
        else a.rect(12, y + 4, 1, 3, hair);
        if (side) a.rect(10, y + 6, 1, 2, INK);
        else {
          a.rect(5, y + 6, 1, 2, INK);
          a.rect(10, y + 6, 1, 2, INK);
        }
      }
      if (style === "long") {
        a.rect(2, y + 4, 2, 9, hair);
        if (!side) a.rect(12, y + 4, 2, 9, hair);
      }
      if (style === "puff") {
        a.blob(4, y + 1, 3, 3, hair);
        a.blob(12, y + 1, 3, 3, hair);
      }
      if (style === "cap") {
        a.rect(2, y, 12, 3, "#e2657a");
        if (row !== 3) a.rect(side ? 8 : 3, y + 3, side ? 8 : 10, 1, "#a83f57");
      }
      if (style === "beard" && row !== 3) a.rect(side ? 7 : 4, y + 9, side ? 6 : 8, 2, hair);
      if (row === 1) {
        // Drawn facing right; mirror for left.
        const m = new Art(16, 24);
        for (let j = 0; j < 24; j++)
          for (let i = 0; i < 16; i++) m.px.set(a.px.subarray((j * 16 + i) * 4, (j * 16 + i) * 4 + 4), (j * 16 + 15 - i) * 4);
        sheet.paste(m, col * 16, row * 24);
      } else sheet.paste(a, col * 16, row * 24);
    }
  return sheet;
}

// Pet companions: one 16 x 16 sprite each, facing the viewer.
const pals = {
  ember(a) {
    // A small fire fox with a flame-tipped tail.
    a.blob(12.5, 9, 2.5, 4, INK);
    a.blob(12.5, 9, 1.5, 3, "#ffcf56");
    for (const x of [3, 9]) {
      a.rect(x, 2, 3, 4, INK);
      a.rect(x + 1, 3, 1, 3, "#ffcf56");
    }
    a.box(2, 4, 11, 8, "#f08040", INK);
    a.box(4, 10, 8, 5, "#f08040", INK);
    a.rect(5, 8, 5, 3, "#fff0d0");
    a.rect(4, 6, 1, 2, INK);
    a.rect(10, 6, 1, 2, INK);
    a.rect(7, 9, 1, 1, INK);
  },
  pebble(a) {
    // A turtle with a rock for a shell.
    a.rect(2, 12, 3, 3, INK);
    a.rect(11, 12, 3, 3, INK);
    a.blob(8, 8, 7.5, 6, INK);
    a.blob(8, 8, 6.5, 5, "#8a94a6");
    a.rect(5, 4, 4, 2, "#b9c2d0");
    a.rect(9, 6, 3, 2, "#6d7789");
    a.box(4, 8, 8, 7, "#9fd08a", INK);
    a.rect(6, 10, 1, 2, INK);
    a.rect(9, 10, 1, 2, INK);
    a.rect(7, 13, 2, 1, INK);
  },
  sprout(a) {
    // A round seedling with two leaves.
    a.blob(5, 3, 3.5, 2.2, LEAF_DARK);
    a.blob(11, 3, 3.5, 2.2, LEAF);
    a.rect(7, 3, 2, 4, LEAF_DARK);
    a.blob(8, 10.5, 6.5, 5, INK);
    a.blob(8, 10.5, 5.5, 4, "#f2e6c2");
    a.rect(5, 9, 1, 2, INK);
    a.rect(10, 9, 1, 2, INK);
    a.rect(4, 11, 2, 1, "#f4776b");
    a.rect(10, 11, 2, 1, "#f4776b");
    a.rect(7, 12, 2, 1, INK);
  },
};
for (const [name, paint] of Object.entries(pals)) {
  const art = new Art(16, 16);
  paint(art);
  art.save(`pals/${name}.png`);
}

const elements = new Map();
for (const element of seed.elements) {
  const name = element.id.replace("element-", "");
  const art = new Art(element.width * TILE, element.height * TILE);
  draw[name](art);
  art.save(`elements/${name}.png`);
  elements.set(element.id, { ...element, art });
}
for (const [name, look] of Object.entries(people)) person(look).save(`avatars/${name}.png`);

for (const map of seed.maps) {
  const outdoors = map.id === "map-garden";
  const art = new Art(map.width * TILE, map.height * TILE);
  const [a, b] = outdoors ? ["#a5d68b", "#9ccf84"] : ["#e9d3ae", "#e2c99f"];
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) art.rect(x * TILE, y * TILE, TILE, TILE, (x + y) % 2 ? a : b);
  const placed = map.elements.map(([id, x, y]) => ({ element: elements.get(id), x, y }));
  placed.sort((p, q) => p.element.static - q.element.static || p.y + p.element.height - q.y - q.element.height);
  for (const { element, x, y } of placed) art.paste(element.art, x * TILE, y * TILE);
  art.save(`${map.thumbnail.replace("/assets/", "")}`, 1);
}
