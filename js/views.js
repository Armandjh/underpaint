// Turns a painting plus the artist's choices into the picture on screen, and
// remembers recent results so flipping between views is instant.

import * as im from './imaging.js';

const WORK = 640;       // long side, in pixels, that the study views are computed at
const OUT = 1400;       // long side of the pixel view when drawn or saved

const sources = new Map();
export function source(painting) {
  if (!sources.has(painting.id)) {
    const loading = im.loadImage(painting.image);
    loading.catch(() => sources.delete(painting.id));
    sources.set(painting.id, loading);
    if (sources.size > 4) sources.delete(sources.keys().next().value);
  }
  return sources.get(painting.id);
}

const cache = new Map();
function memo(key, make) {
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); cache.set(key, hit);
    return hit;
  }
  const made = make();
  cache.set(key, made);
  if (cache.size > 36) cache.delete(cache.keys().next().value);
  return made;
}

const cropKey = (c) => (c ? [c.x, c.y, c.w, c.h].map((n) => n.toFixed(4)).join(',') : 'all');

export function pixels(painting, img, crop) {
  return memo(`${painting.id}|${cropKey(crop)}|px`, () => im.readPixels(img, crop || im.FULL, WORK));
}

// view: pixels | simple | values | original.  s: { blocks, tones, colors }
export function viewCanvas(painting, img, crop, view, s) {
  const base = `${painting.id}|${cropKey(crop)}|${view}`;
  if (view === 'original') return memo(base, () => im.cropCanvas(img, crop || im.FULL, 2000));
  const px = pixels(painting, img, crop);
  if (view === 'values') return memo(`${base}|${s.tones}`, () => im.imageDataCanvas(im.valueStudy(px, s.tones).image));
  if (view === 'simple') return memo(`${base}|${s.colors}`, () => im.imageDataCanvas(im.simplify(px, s.colors)));
  return memo(`${base}|${s.blocks}`, () => {
    const scale = OUT / Math.max(px.width, px.height);
    return im.gridCanvas(im.pixelGrid(px, s.blocks), px.width * scale, px.height * scale);
  });
}

export function gridSize(painting, img, crop, blocks) {
  const g = im.pixelGrid(pixels(painting, img, crop), blocks);
  return { cols: g.cols, rows: g.rows };
}

export function palette(painting, img, crop, count) {
  return memo(`${painting.id}|${cropKey(crop)}|pal|${count}`, () => im.extractPalette(im.readPixels(img, crop || im.FULL, 220), count));
}

// A hidden-subject thumbnail for the library, made from the small image.
export function pixelThumb(painting) {
  return memo(`${painting.id}|thumb`, async () => {
    const img = await im.loadImage(painting.thumb);
    const px = im.readPixels(img, im.FULL, 240);
    return im.gridCanvas(im.pixelGrid(px, 10), 360, 360 / painting.aspect);
  });
}

// Steps from the artist's blocks to the real painting, for the reveal.
export function revealSteps(painting, img, crop, fromBlocks) {
  const px = pixels(painting, img, crop);
  const steps = [];
  for (let cols = Math.max(8, fromBlocks); cols < 200; cols = Math.round(cols * 1.7)) {
    const g = im.pixelGrid(px, cols);
    steps.push(im.gridCanvas(g, g.cols, g.rows));
  }
  return steps;
}
