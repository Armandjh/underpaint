// Study views, made in the browser from one image. No server, no AI:
// averaging, grouping similar colors, and smoothing that keeps edges.

// ---------- color math ----------

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const GAMMA_STEPS = 4096;
const GAMMA = new Uint8ClampedArray(GAMMA_STEPS + 1);
for (let i = 0; i <= GAMMA_STEPS; i++) {
  const v = i / GAMMA_STEPS;
  GAMMA[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
}
const toSrgb8 = (v) => GAMMA[v <= 0 ? 0 : v >= 1 ? GAMMA_STEPS : (v * GAMMA_STEPS + 0.5) | 0];

// Oklab: distances in it match how different two colors look.
function labOfPixels(data, n) {
  const lab = new Float32Array(n * 3);
  for (let p = 0, i = 0, o = 0; p < n; p++, i += 4, o += 3) {
    const r = LIN[data[i]], g = LIN[data[i + 1]], b = LIN[data[i + 2]];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    lab[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    lab[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    lab[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return lab;
}

function labToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toSrgb8(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb8(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb8(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export const hexOf = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

// ---------- canvas helpers ----------

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = url;
  });
}

export const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

function cropRect(img, crop) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const sx = Math.round(crop.x * W), sy = Math.round(crop.y * H);
  return { sx, sy, sw: Math.max(1, Math.min(W - sx, Math.round(crop.w * W))), sh: Math.max(1, Math.min(H - sy, Math.round(crop.h * H))) };
}

// The (cropped) painting drawn onto a canvas no bigger than maxDim on its long side.
export function cropCanvas(img, crop = FULL, maxDim = 2000) {
  const { sx, sy, sw, sh } = cropRect(img, crop);
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const c = makeCanvas(sw * scale, sh * scale);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

export function readPixels(img, crop = FULL, maxDim = 640) {
  const { sx, sy, sw, sh } = cropRect(img, crop);
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const c = makeCanvas(sw * scale, sh * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}

export function imageDataCanvas(px) {
  const c = makeCanvas(px.width, px.height);
  c.getContext('2d').putImageData(px, 0, 0);
  return c;
}

export function copyCanvas(src, maxDim = 600) {
  const scale = Math.min(1, maxDim / Math.max(src.width, src.height));
  const c = makeCanvas(src.width * scale, src.height * scale);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function canvasBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not export image'))), type, quality);
  });
}

// ---------- Pixelated: a coarse grid, each block the true average of its area ----------

export function pixelGrid(px, cols) {
  const { width: w, height: h, data } = px;
  cols = Math.max(1, Math.min(cols, w));
  const rows = Math.max(1, Math.min(h, Math.round((cols * h) / w)));
  const colors = new Uint8ClampedArray(cols * rows * 3);
  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.floor((gy * h) / rows), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / rows));
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor((gx * w) / cols), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / cols));
      let r = 0, g = 0, b = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) {
          r += LIN[data[i]]; g += LIN[data[i + 1]]; b += LIN[data[i + 2]];   // average light, not numbers
        }
      }
      const n = (x1 - x0) * (y1 - y0), o = (gy * cols + gx) * 3;
      colors[o] = toSrgb8(r / n); colors[o + 1] = toSrgb8(g / n); colors[o + 2] = toSrgb8(b / n);
    }
  }
  return { cols, rows, colors };
}

export function gridCanvas(grid, outW, outH) {
  const c = makeCanvas(outW, outH);
  const ctx = c.getContext('2d');
  const { cols, rows, colors } = grid;
  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.round((gy * c.height) / rows), y1 = Math.round(((gy + 1) * c.height) / rows);
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.round((gx * c.width) / cols), x1 = Math.round(((gx + 1) * c.width) / cols);
      const o = (gy * cols + gx) * 3;
      ctx.fillStyle = `rgb(${colors[o]},${colors[o + 1]},${colors[o + 2]})`;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  return c;
}

// ---------- grouping colors (k-means) ----------

function seededRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Finds k representative colors. Seeded, so the same painting always gives the same result.
function kmeans(lab, n, k, { maxSamples = 16000, iterations = 14, seed = 20261216 } = {}) {
  const rand = seededRandom(seed);
  const m = Math.min(n, maxSamples);
  const pts = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) {
    const src = m === n ? i : Math.min(n - 1, Math.floor(((i + rand()) * n) / m));
    pts[i * 3] = lab[src * 3]; pts[i * 3 + 1] = lab[src * 3 + 1]; pts[i * 3 + 2] = lab[src * 3 + 2];
  }
  k = Math.max(1, Math.min(k, m));
  const cent = new Float32Array(k * 3);
  const dist = new Float32Array(m).fill(Infinity);
  let pick = Math.floor(rand() * m);
  for (let c = 0; c < k; c++) {
    cent[c * 3] = pts[pick * 3]; cent[c * 3 + 1] = pts[pick * 3 + 1]; cent[c * 3 + 2] = pts[pick * 3 + 2];
    let total = 0;
    for (let i = 0; i < m; i++) {
      const dl = pts[i * 3] - cent[c * 3], da = pts[i * 3 + 1] - cent[c * 3 + 1], db = pts[i * 3 + 2] - cent[c * 3 + 2];
      const d = dl * dl + da * da + db * db;
      if (d < dist[i]) dist[i] = d;
      total += dist[i];
    }
    let target = rand() * total;
    pick = m - 1;
    for (let i = 0; i < m; i++) { target -= dist[i]; if (target <= 0) { pick = i; break; } }
  }
  const sums = new Float64Array(k * 3), counts = new Uint32Array(k);
  for (let it = 0; it < iterations; it++) {
    sums.fill(0); counts.fill(0);
    for (let i = 0; i < m; i++) {
      const L = pts[i * 3], A = pts[i * 3 + 1], B = pts[i * 3 + 2];
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const dl = L - cent[c * 3], da = A - cent[c * 3 + 1], db = B - cent[c * 3 + 2];
        const d = dl * dl + da * da + db * db;
        if (d < bd) { bd = d; best = c; }
      }
      sums[best * 3] += L; sums[best * 3 + 1] += A; sums[best * 3 + 2] += B; counts[best]++;
    }
    for (let c = 0; c < k; c++) {
      if (!counts[c]) continue;
      cent[c * 3] = sums[c * 3] / counts[c]; cent[c * 3 + 1] = sums[c * 3 + 1] / counts[c]; cent[c * 3 + 2] = sums[c * 3 + 2] / counts[c];
    }
  }
  return { centroids: cent, counts, k, samples: m };
}

function nearestLabels(lab, n, cent, k) {
  const labels = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const L = lab[i * 3], A = lab[i * 3 + 1], B = lab[i * 3 + 2];
    let best = 0, bd = Infinity;
    for (let c = 0; c < k; c++) {
      const dl = L - cent[c * 3], da = A - cent[c * 3 + 1], db = B - cent[c * 3 + 2];
      const d = dl * dl + da * da + db * db;
      if (d < bd) { bd = d; best = c; }
    }
    labels[i] = best;
  }
  return labels;
}

// Each pixel takes the most common label around it: removes specks, keeps big shapes.
function modeFilter(labels, w, h, k, r) {
  const out = new Uint8Array(labels.length);
  const counts = new Uint16Array(k);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      counts.fill(0);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0, i = yy * w + x0; xx <= x1; xx++, i++) counts[labels[i]]++;
      }
      const own = labels[y * w + x];
      let best = own, bc = counts[own];
      for (let c = 0; c < k; c++) if (counts[c] > bc) { bc = counts[c]; best = c; }
      out[y * w + x] = best;
    }
  }
  return out;
}

// ---------- smoothing that keeps edges (Kuwahara filter) ----------

function kuwahara(px, r) {
  const w = px.width, h = px.height, d = px.data, W1 = w + 1;
  const size = W1 * (h + 1);
  const SR = new Float64Array(size), SG = new Float64Array(size), SB = new Float64Array(size);
  const SL = new Float64Array(size), SQ = new Float64Array(size);
  for (let y = 0; y < h; y++) {
    let rr = 0, gg = 0, bb = 0, ll = 0, qq = 0;
    for (let x = 0, i = y * w * 4, o = (y + 1) * W1 + 1, up = y * W1 + 1; x < w; x++, i += 4, o++, up++) {
      const R = d[i], G = d[i + 1], B = d[i + 2], L = 0.299 * R + 0.587 * G + 0.114 * B;
      rr += R; gg += G; bb += B; ll += L; qq += L * L;
      SR[o] = SR[up] + rr; SG[o] = SG[up] + gg; SB[o] = SB[up] + bb; SL[o] = SL[up] + ll; SQ[o] = SQ[up] + qq;
    }
  }
  const out = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yd = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xd = Math.min(w, x + r + 1);
      let best = Infinity, br = 0, bg = 0, bb = 0;
      for (let q = 0; q < 4; q++) {
        const x0 = q & 1 ? x : xa, x1 = q & 1 ? xd : x + 1;
        const y0 = q & 2 ? y : ya, y1 = q & 2 ? yd : y + 1;
        const A = y0 * W1 + x0, B = y0 * W1 + x1, C = y1 * W1 + x0, D = y1 * W1 + x1;
        const n = (x1 - x0) * (y1 - y0);
        const l = (SL[D] - SL[B] - SL[C] + SL[A]) / n;
        const v = (SQ[D] - SQ[B] - SQ[C] + SQ[A]) / n - l * l;
        if (v < best) {
          best = v;
          br = (SR[D] - SR[B] - SR[C] + SR[A]) / n;
          bg = (SG[D] - SG[B] - SG[C] + SG[A]) / n;
          bb = (SB[D] - SB[B] - SB[C] + SB[A]) / n;
        }
      }
      const i = (y * w + x) * 4;
      out[i] = br; out[i + 1] = bg; out[i + 2] = bb; out[i + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

function paintLabels(labels, w, h, rgb) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, o = 0; i < labels.length; i++, o += 4) {
    const c = labels[i] * 3;
    out[o] = rgb[c]; out[o + 1] = rgb[c + 1]; out[o + 2] = rgb[c + 2]; out[o + 3] = 255;
  }
  return new ImageData(out, w, h);
}

// ---------- Simplified: big shapes and color groups ----------

export function simplify(px, colorCount) {
  const { width: w, height: h } = px, n = w * h;
  const smooth = kuwahara(px, Math.max(2, Math.round(Math.max(w, h) / 150)));
  const lab = labOfPixels(smooth.data, n);
  const { centroids, k } = kmeans(lab, n, colorCount);
  let labels = nearestLabels(lab, n, centroids, k);
  labels = modeFilter(labels, w, h, k, 2);
  labels = modeFilter(labels, w, h, k, 2);
  const rgb = new Uint8ClampedArray(k * 3);
  for (let c = 0; c < k; c++) rgb.set(labToRgb(centroids[c * 3], centroids[c * 3 + 1], centroids[c * 3 + 2]), c * 3);
  return paintLabels(labels, w, h, rgb);
}

// ---------- Values: light and shadow in 3, 5 or 7 tones ----------

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) sum += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / (2 * r + 1);
      sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / (2 * r + 1);
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

export function valueStudy(px, tones) {
  const { width: w, height: h, data } = px, n = w * h;
  let light = new Float32Array(n);   // perceived lightness, 0 to 1
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    light[p] = Math.cbrt(0.2126 * LIN[data[i]] + 0.7152 * LIN[data[i + 1]] + 0.0722 * LIN[data[i + 2]]);
  }
  const r = Math.max(1, Math.round(Math.max(w, h) / 260));
  light = boxBlur(boxBlur(light, w, h, r), w, h, r);

  // Choose the tones from the painting itself, so a dark painting still gets separated values.
  const hist = new Float64Array(256);
  for (let p = 0; p < n; p++) hist[Math.min(255, (light[p] * 255) | 0)]++;
  const cent = new Float64Array(tones);
  for (let t = 0, acc = 0, b = 0; t < tones; t++) {
    const target = ((t + 0.5) / tones) * n;
    while (b < 255 && acc + hist[b] < target) acc += hist[b++];
    cent[t] = b;
  }
  const lut = new Uint8Array(256);
  for (let it = 0; it < 24; it++) {
    const sum = new Float64Array(tones), cnt = new Float64Array(tones);
    for (let b = 0; b < 256; b++) {
      let best = 0, bd = Infinity;
      for (let t = 0; t < tones; t++) { const d = Math.abs(b - cent[t]); if (d < bd) { bd = d; best = t; } }
      lut[b] = best; sum[best] += b * hist[b]; cnt[best] += hist[b];
    }
    for (let t = 0; t < tones; t++) if (cnt[t]) cent[t] = sum[t] / cnt[t];
  }
  const order = [...cent.keys()].sort((a, b) => cent[a] - cent[b]);
  const rank = new Uint8Array(tones);
  order.forEach((t, i) => { rank[t] = i; });
  let labels = new Uint8Array(n);
  for (let p = 0; p < n; p++) labels[p] = rank[lut[Math.min(255, (light[p] * 255) | 0)]];
  labels = modeFilter(labels, w, h, tones, 1);
  const rgb = new Uint8ClampedArray(tones * 3);
  const grays = order.map((t, i) => {
    const g = toSrgb8((cent[t] / 255) ** 3);
    rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = g;
    return g;
  });
  return { image: paintLabels(labels, w, h, rgb), grays };
}

// ---------- Palette: the key colors, dark to light ----------

// Plain averaging would return only the big muddy masses and miss the small
// saturated notes a painter needs (the red of an apple). So: group into many
// more colors than asked for, then keep the ones that are both common and
// clearly different from those already kept.
export function extractPalette(px, count) {
  const n = px.width * px.height;
  const lab = labOfPixels(px.data, n);
  const { centroids, counts, k, samples } = kmeans(lab, n, 48, { maxSamples: 24000, iterations: 22 });
  const groups = [];
  for (let c = 0; c < k; c++) {
    if (counts[c] / samples < 0.001) continue;      // too few pixels to be a real note
    groups.push({ L: centroids[c * 3], a: centroids[c * 3 + 1], b: centroids[c * 3 + 2], share: counts[c] / samples });
  }
  const gap = (p, q) => Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);

  const kept = [groups.reduce((best, g) => (g.share > best.share ? g : best))];
  while (kept.length < Math.min(count, groups.length)) {
    let best = null, bestScore = -1;
    for (const g of groups) {
      if (kept.includes(g)) continue;
      const vivid = 1 + 3 * Math.hypot(g.a, g.b);   // a saturated note earns its place sooner
      const score = Math.min(...kept.map((q) => gap(g, q))) * Math.pow(g.share, 0.3) * vivid;
      if (score > bestScore) { bestScore = score; best = g; }
    }
    kept.push(best);
  }
  // Each leftover group counts toward the kept color it is closest to.
  const shares = kept.map((g) => g.share);
  for (const g of groups) {
    if (kept.includes(g)) continue;
    let near = 0;
    for (let i = 1; i < kept.length; i++) if (gap(g, kept[i]) < gap(g, kept[near])) near = i;
    shares[near] += g.share;
  }
  return kept
    .map((g, i) => {
      const [r, gr, b] = labToRgb(g.L, g.a, g.b);
      return { r, g: gr, b, hex: hexOf(r, gr, b), share: shares[i], light: g.L };
    })
    .sort((p, q) => p.light - q.light);
}
