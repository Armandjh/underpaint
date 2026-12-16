// Palette files the painting apps import.
//   .aco      Adobe color swatch: Procreate and Clip Studio both read it.
//   .swatches Procreate's own format: a zip holding one Swatches.json with 30 slots.

// ---------- .aco ----------

export function acoBytes(colors) {
  const names = colors.map((c) => c.hex);
  const v1 = 4 + colors.length * 10;
  const v2 = 4 + colors.reduce((sum, _, i) => sum + 10 + 4 + (names[i].length + 1) * 2, 0);
  const view = new DataView(new ArrayBuffer(v1 + v2));
  let o = 0;
  const u16 = (v) => { view.setUint16(o, v); o += 2; };          // big-endian throughout
  const color = (c) => { u16(0); u16(c.r * 257); u16(c.g * 257); u16(c.b * 257); u16(0); };
  u16(1); u16(colors.length);
  colors.forEach(color);
  u16(2); u16(colors.length);
  colors.forEach((c, i) => {
    color(c);
    view.setUint32(o, names[i].length + 1); o += 4;
    for (const ch of names[i]) u16(ch.charCodeAt(0));
    u16(0);
  });
  return new Uint8Array(view.buffer);
}

// ---------- .swatches ----------

function rgbToHsb(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max ? d / max : 0, max];
}

export async function swatchesBytes(name, colors) {
  const swatches = Array.from({ length: 30 }, (_, i) => {
    const c = colors[i];
    if (!c) return null;
    const [hue, saturation, brightness] = rgbToHsb(c.r, c.g, c.b);
    return { hue, saturation, brightness, alpha: 1, colorSpace: 0 };
  });
  const json = new TextEncoder().encode(JSON.stringify([{ name, swatches }]));
  return zip('Swatches.json', json);
}

// ---------- a one-file zip ----------

let crcTable;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Procreate's own files are compressed, so compress when the browser can.
async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function zip(fileName, data) {
  const packed = await deflateRaw(data);
  const body = packed || data;
  const method = packed ? 8 : 0;
  const name = new TextEncoder().encode(fileName);
  const crc = crc32(data);
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  const localSize = 30 + name.length;
  const centralSize = 46 + name.length;
  const out = new Uint8Array(localSize + body.length + centralSize + 22);
  const view = new DataView(out.buffer);
  let o = 0;
  const u16 = (v) => { view.setUint16(o, v, true); o += 2; };
  const u32 = (v) => { view.setUint32(o, v, true); o += 4; };
  const shared = () => { u16(20); u16(0); u16(method); u16(time); u16(date); u32(crc); u32(body.length); u32(data.length); u16(name.length); u16(0); };

  u32(0x04034b50); shared();
  out.set(name, o); o += name.length;
  out.set(body, o); o += body.length;

  const centralAt = o;
  u32(0x02014b50); u16(20); shared();
  u16(0); u16(0); u16(0); u32(0); u32(0);
  out.set(name, o); o += name.length;

  u32(0x06054b50); u16(0); u16(0); u16(1); u16(1); u32(centralSize); u32(centralAt); u16(0);
  return out;
}
