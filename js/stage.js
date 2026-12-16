// The picture area: shows one canvas, lets the artist pinch or scroll to zoom
// and drag to pan, and reports which part of the picture is in view so it can
// be cropped to.

import { h, icon } from './ui.js';

const MAX_ZOOM = 8;

export function createStage({ onChange } = {}) {
  const holder = h('div', { class: 'stage-canvas' });
  const zoomOut = h('button', { type: 'button', class: 'stage-btn', 'aria-label': 'Zoom out', onClick: () => zoomBy(1 / 1.6) }, icon('minus', 18));
  const zoomIn = h('button', { type: 'button', class: 'stage-btn', 'aria-label': 'Zoom in', onClick: () => zoomBy(1.6) }, icon('plus', 18));
  const tools = h('div', { class: 'stage-tools' }, zoomOut, zoomIn);
  const el = h('div', { class: 'stage' }, holder, tools);

  let canvas = null, scale = 1, tx = 0, ty = 0, locked = false;
  const pointers = new Map();
  let pinch = null, lastTap = 0;

  function fit() {
    const bw = el.clientWidth, bh = el.clientHeight;
    if (!canvas || !bw || !bh) return { bw, bh, fw: bw, fh: bh };
    const ar = canvas.width / canvas.height;
    const fw = Math.min(bw, bh * ar);
    return { bw, bh, fw, fh: fw / ar };
  }

  function apply() {
    const { bw, bh, fw, fh } = fit();
    scale = Math.max(1, Math.min(MAX_ZOOM, scale));
    const mx = Math.max(0, (fw * scale - bw) / 2), my = Math.max(0, (fh * scale - bh) / 2);
    tx = Math.max(-mx, Math.min(mx, tx));
    ty = Math.max(-my, Math.min(my, ty));
    holder.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    el.classList.toggle('zoomed', scale > 1.001);
    zoomOut.disabled = scale <= 1.001;
    zoomIn.disabled = scale >= MAX_ZOOM - 0.001;
    onChange?.(api);
  }

  // Zoom so the picture point under (px, py), measured from the stage's center, stays put.
  function zoomAt(next, px, py) {
    next = Math.max(1, Math.min(MAX_ZOOM, next));
    const ix = (px - tx) / scale, iy = (py - ty) / scale;
    scale = next;
    tx = px - ix * scale;
    ty = py - iy * scale;
    apply();
  }
  const zoomBy = (factor) => { if (!locked) zoomAt(scale * factor, 0, 0); };

  const fromCenter = (e) => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2];
  };

  el.addEventListener('pointerdown', (e) => {
    if (locked || e.target.closest('button')) return;
    pointers.set(e.pointerId, fromCenter(e));
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, scale, ix: (mid[0] - tx) / scale, iy: (mid[1] - ty) / scale };
    }
    if (pointers.size === 1 && e.pointerType !== 'mouse') {
      const now = performance.now();
      if (now - lastTap < 320) { const [x, y] = fromCenter(e); zoomAt(scale > 1.2 ? 1 : 2.5, x, y); lastTap = 0; } else lastTap = now;
    }
    if (scale > 1.001 || pointers.size === 2) el.setPointerCapture?.(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const before = pointers.get(e.pointerId), now = fromCenter(e);
    pointers.set(e.pointerId, now);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      scale = Math.max(1, Math.min(MAX_ZOOM, pinch.scale * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.dist)));
      tx = mid[0] - pinch.ix * scale;
      ty = mid[1] - pinch.iy * scale;
      apply();
    } else if (pointers.size === 1 && scale > 1.001) {
      tx += now[0] - before[0];
      ty += now[1] - before[1];
      apply();
    }
  });

  const release = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('dblclick', (e) => { if (!locked && !e.target.closest('button')) { const [x, y] = fromCenter(e); zoomAt(scale > 1.2 ? 1 : 2.5, x, y); } });
  el.addEventListener('wheel', (e) => {
    if (locked || !(e.ctrlKey || e.metaKey)) return;     // trackpad pinch arrives as ctrl + wheel
    e.preventDefault();
    const [x, y] = fromCenter(e);
    zoomAt(scale * Math.exp(-e.deltaY * 0.01), x, y);
  }, { passive: false });

  const observer = new ResizeObserver(() => apply());
  observer.observe(el);

  const api = {
    el,
    get zoom() { return scale; },
    show(next, { aspect } = {}) {
      canvas = next;
      holder.replaceChildren(next);
      el.style.setProperty('--ar', String(aspect || next.width / next.height));
      apply();
    },
    reset() { scale = 1; tx = 0; ty = 0; apply(); },
    lock(on) { locked = on; el.classList.toggle('locked', on); if (on) api.reset(); },
    // The part of the picture in view, as fractions of the picture (0 to 1).
    visible() {
      const { bw, bh, fw, fh } = fit();
      const clamp = (v) => Math.max(0, Math.min(1, v));
      const x0 = clamp((-bw / 2 - tx) / (fw * scale) + 0.5), x1 = clamp((bw / 2 - tx) / (fw * scale) + 0.5);
      const y0 = clamp((-bh / 2 - ty) / (fh * scale) + 0.5), y1 = clamp((bh / 2 - ty) / (fh * scale) + 0.5);
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    },
    overlay(node) { el.append(node); return node; },
    destroy() { observer.disconnect(); },
  };
  return api;
}
