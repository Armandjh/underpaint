// Today's painting (and any painting picked from the library): explore the
// study views, read the palette, send things to the painting app, start a session.

import { app, settings, saveSettings, studiedIds, fmtDate, SUBJECT_NAMES, DIFFICULTY } from './state.js';
import { h, icon, segmented, toggle, toast, nextFrame } from './ui.js';
import { createStage } from './stage.js';
import { FULL } from './imaging.js';
import * as views from './views.js';
import * as session from './session.js';
import { openExport } from './export.js';
import { topbar } from './chrome.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

export async function studyScreen(painting, { today = false } = {}) {
  const known = studiedIds().has(painting.id);      // studied before: nothing left to hide
  let view = settings.view === 'original' && !known ? 'pixels' : settings.view;
  let crop = null, peeked = false, img = null, ticket = 0, colors = [];

  // ---------- picture ----------
  const badge = h('span', { class: 'badge' });
  const cropBtn = h('button', { type: 'button', class: 'pill-btn stage-crop', hidden: true, onClick: studyThisPart }, icon('crop', 16), 'Study this part');
  const uncropBtn = h('button', { type: 'button', class: 'pill-btn stage-uncrop', hidden: true, onClick: () => { crop = null; stage.reset(); draw(); } }, 'Show whole painting');
  const veil = h('div', { class: 'veil', hidden: true },
    icon('lock', 28),
    h('p', { class: 'veil-title' }, 'Hidden until you finish'),
    h('p', { class: 'veil-sub' }, 'Guessing the subject is half the fun.'),
    h('button', { type: 'button', class: 'pill-btn', onClick: () => { peeked = true; draw(); } }, 'Peek anyway'));
  const working = h('div', { class: 'working', hidden: true, role: 'status' }, 'Working…');
  const stage = createStage({ onChange: (s) => { cropBtn.hidden = s.zoom <= 1.15 || !veil.hidden; } });
  stage.el.style.setProperty('--ar', String(painting.aspect));
  [badge, cropBtn, uncropBtn, veil, working].forEach((node) => stage.overlay(node));

  const viewSeg = segmented({
    label: 'Study view',
    value: view,
    options: [{ value: 'pixels', label: 'Pixels' }, { value: 'simple', label: 'Simple' }, { value: 'values', label: 'Values' }, { value: 'original', label: 'Original' }],
    onChange: (v) => { view = v; saveSettings({ view: v }); renderControl(); draw(); },
  });
  const control = h('div', { class: 'control-row' });

  function renderControl() {
    const row = (label, key, options) => [
      h('span', { class: 'control-label' }, label),
      segmented({ label, value: settings[key], options, onChange: (v) => { saveSettings({ [key]: v }); draw(); } }),
    ];
    if (view === 'pixels') control.replaceChildren(...row('Block size', 'blocks', [{ value: 8, label: 'Coarse' }, { value: 12, label: 'Medium' }, { value: 20, label: 'Fine' }]));
    else if (view === 'values') control.replaceChildren(...row('Tones', 'tones', [3, 5, 7].map((n) => ({ value: n, label: String(n) }))));
    else if (view === 'simple') control.replaceChildren(...row('Colors', 'colors', [8, 10, 12].map((n) => ({ value: n, label: String(n) }))));
    else control.replaceChildren(h('span', { class: 'control-label' }, known || peeked ? 'Pinch or double-tap to zoom in.' : 'Unlocks when your timer ends.'));
  }

  function studyThisPart() {
    const v = stage.visible(), base = crop || FULL;
    if (v.w < 0.04 || v.h < 0.04) return;
    crop = { x: base.x + v.x * base.w, y: base.y + v.y * base.h, w: v.w * base.w, h: v.h * base.h };
    stage.reset();
    draw();
  }

  async function draw() {
    const mine = ++ticket;
    working.hidden = false;
    await nextFrame();                      // let "Working…" paint before the heavy math
    try {
      img ??= await views.source(painting);
      if (mine !== ticket) return;
      const hide = view === 'original' && !known && !peeked;
      stage.show(views.viewCanvas(painting, img, crop, view, settings));
      stage.lock(hide);
      stage.el.classList.toggle('veiled', hide);
      veil.hidden = !hide;
      if (view === 'pixels') { const g = views.gridSize(painting, img, crop, settings.blocks); badge.textContent = `${g.cols} × ${g.rows} blocks`; }
      else if (view === 'values') badge.textContent = `${settings.tones} tones`;
      else if (view === 'simple') badge.textContent = `${settings.colors} colors`;
      else badge.textContent = hide ? 'Hidden' : 'Original';
      uncropBtn.hidden = !crop;
      colors = views.palette(painting, img, crop, settings.paletteCount);
      renderPalette();
      if (view === 'original') renderControl();
    } catch {
      badge.textContent = 'Could not load this painting';
    } finally {
      if (mine === ticket) working.hidden = true;
    }
  }

  // ---------- palette ----------
  const swatches = h('div', { class: 'swatches' });
  function renderPalette() {
    swatches.style.setProperty('--n', String(Math.ceil(colors.length / 2)));      // always two tidy rows
    swatches.replaceChildren(...colors.map((c) =>
      h('button', { type: 'button', class: 'swatch', 'aria-label': `Copy ${c.hex}`, onClick: () => copyHex(c.hex) },
        h('span', { class: 'swatch-color', style: { background: c.hex } }), h('span', { class: 'swatch-hex' }, c.hex))));
  }
  async function copyHex(hex) {
    try { await navigator.clipboard.writeText(hex); toast(`${hex} copied`); } catch { toast(hex); }
  }
  const countSeg = segmented({
    label: 'Number of palette colors',
    value: settings.paletteCount,
    options: [6, 8, 10].map((n) => ({ value: n, label: String(n) })),
    onChange: (n) => { saveSettings({ paletteCount: n }); if (img) { colors = views.palette(painting, img, crop, n); renderPalette(); } },
  });

  function sendTo(target) {
    if (!img) return;
    const safeView = view === 'original' && !known && !peeked ? 'pixels' : view;
    openExport({
      target, colors, view: safeView,
      canvas: views.viewCanvas(painting, img, crop, safeView, settings),
      label: known ? painting.title : `Underpaint ${fmtDate(Date.now(), { month: 'short', day: 'numeric' })}`,
    });
  }

  // ---------- session ----------
  const running = session.active();
  const startLabel = h('span', null, '');
  const setStartLabel = () => { startLabel.textContent = `Start ${settings.minutes}-min study`; };
  setStartLabel();
  const startBtn = running
    ? h('a', { class: 'btn primary', href: '#/session' }, 'Return to your session', icon('arrow', 18))
    : h('button', { type: 'button', class: 'btn primary', onClick: start }, startLabel, icon('arrow', 18));

  function start() {
    session.start({
      paintingId: painting.id,
      view: view === 'original' ? 'pixels' : view,
      blocks: settings.blocks, tones: settings.tones, colors: settings.colors,
      crop,
      plannedMs: settings.minutes * 60000,
      bell: settings.bell,
    });
    location.hash = '#/session';
  }

  const sessionCard = running ? null : h('div', { class: 'card options' },
    h('div', { class: 'control-row' },
      h('span', { class: 'control-label' }, 'Length'),
      segmented({ label: 'Session length', value: settings.minutes, options: [15, 30, 60].map((n) => ({ value: n, label: `${n} min` })), onChange: (n) => { saveSettings({ minutes: n }); setStartLabel(); } })),
    h('label', { class: 'switch-row' },
      h('span', null, h('strong', null, 'Bell at the end'), h('small', null, 'Rings even when Underpaint is hidden behind your painting app. It plays a silent track to do that, which pauses music from other apps.')),
      toggle({ checked: settings.bell, label: 'Bell at the end', onChange: (on) => saveSettings({ bell: on }) })));

  // ---------- page ----------
  const tags = [SUBJECT_NAMES[painting.subject], cap(painting.mood), cap(painting.color), DIFFICULTY[painting.difficulty]];
  const eyebrow = today ? `${fmtDate(Date.now())} · Today's study${known ? ', done' : ''}` : known ? 'Studied before' : 'From the library';
  const el = h('main', { class: 'screen study' },
    topbar(),
    h('div', { class: 'intro' },
      h('span', { class: 'eyebrow' }, eyebrow),
      h('h1', null, known ? painting.title : 'Paint what you think is there'),
      known ? h('p', { class: 'byline' }, `${painting.artist}, ${painting.date}`) : null,
      h('div', { class: 'tag-row' }, tags.map((t) => h('span', { class: 'tag' }, t)), h('a', { class: 'tag tag-link', href: '#/library' }, 'Choose another'))),
    h('div', { class: 'cols' },
      h('section', { class: 'card viewer', 'aria-label': 'Reference' }, stage.el, viewSeg, control),
      h('div', { class: 'side' },
        h('section', { class: 'block', 'aria-label': 'Palette' },
          h('div', { class: 'block-head' }, h('h2', null, 'Palette'), countSeg),
          swatches,
          h('div', { class: 'pair' },
            h('button', { type: 'button', class: 'btn', onClick: () => sendTo('procreate') }, icon('download', 18), 'Procreate'),
            h('button', { type: 'button', class: 'btn', onClick: () => sendTo('clip') }, icon('download', 18), 'Clip Studio'))),
        h('section', { class: 'block', 'aria-label': 'Session' },
          sessionCard,
          startBtn,
          h('p', { class: 'note center' }, known ? 'Study it again any time.' : 'The original unlocks when the timer ends')),
        h('p', { class: 'credit' }, known
          ? [`${painting.title}. ${painting.artist}, ${painting.date}. ${painting.credit}. Public domain. `, h('a', { href: painting.source, target: '_blank', rel: 'noopener' }, 'See it at the museum')]
          : 'From the Art Institute of Chicago\'s public-domain collection. The title and artist appear when you finish.'))));

  renderControl();
  draw();
  return { el, tab: today ? 'today' : 'library', cleanup: () => stage.destroy() };
}
