// Draws the app icon (four color blocks on the dark ground) as PNG files.
//
//   node tools/make-icons.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const GROUND = [0x12, 0x12, 0x14];
const BLOCKS = [
  { x: 11, y: 11, color: [0xe9, 0xa2, 0x3b] },
  { x: 34, y: 11, color: [0x6c, 0x7f, 0xd8] },
  { x: 11, y: 34, color: [0x7a, 0x60, 0x8c] },
  { x: 34, y: 34, color: [0x33, 0x33, 0x3a] },
];
const SIDE = 19, RADIUS = 4, GRID = 64;   // same geometry as icons/icon.svg

function inBlock(u, v, b) {
  const dx = Math.max(b.x + RADIUS - u, 0, u - (b.x + SIDE - RADIUS));
  const dy = Math.max(b.y + RADIUS - v, 0, v - (b.y + SIDE - RADIUS));
  return u >= b.x && u <= b.x + SIDE && v >= b.y && v <= b.y + SIDE && dx * dx + dy * dy <= RADIUS * RADIUS;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function png(size) {
  const SS = 4;   // samples per pixel edge, for smooth corners
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x + (sx + 0.5) / SS) / size) * GRID, v = ((y + (sy + 0.5) / SS) / size) * GRID;
          const hit = BLOCKS.find((blk) => inBlock(u, v, blk));
          const c = hit ? hit.color : GROUND;
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const o = row + 1 + x * 3, n = SS * SS;
      raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 2;   // 8 bits per channel, RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const dir = new URL('../icons/', import.meta.url);
await mkdir(dir, { recursive: true });
for (const size of [180, 192, 512]) {
  await writeFile(new URL(`icon-${size}.png`, dir), png(size));
  console.log(`icons/icon-${size}.png`);
}
