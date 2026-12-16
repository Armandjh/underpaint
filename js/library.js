// "Choose another": the curated set, shown as color blocks so subjects stay
// hidden until they have been studied.

import { app, studiedIds, todayPainting, SUBJECT_NAMES, DIFFICULTY } from './state.js';
import { h } from './ui.js';
import * as views from './views.js';
import { topbar } from './chrome.js';

const FILTERS = [
  { id: 'any', label: 'Any', test: () => true },
  { id: 'warm', label: 'Warm', test: (p) => p.color === 'warm' },
  { id: 'cool', label: 'Cool', test: (p) => p.color === 'cool' },
  { id: 'calm', label: 'Calm', test: (p) => p.mood === 'calm' },
  { id: 'moody', label: 'Moody', test: (p) => p.mood === 'moody' || p.mood === 'dramatic' },
  { id: 'landscapes', label: 'Landscapes', test: (p) => p.subject === 'landscape' },
  { id: 'still', label: 'Still life', test: (p) => p.subject === 'still life' },
  { id: 'people', label: 'People', test: (p) => ['figures', 'portrait', 'city'].includes(p.subject) },
  { id: 'easy', label: 'Easy', test: (p) => p.difficulty === 1 },
];
let chosen = 'any';
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export async function libraryScreen() {
  const done = studiedIds(), today = todayPainting();
  const grid = h('div', { class: 'library-grid' });
  const empty = h('p', { class: 'note', hidden: true }, 'Nothing matches yet. The full set will have about 120 paintings.');

  function card(p) {
    const known = done.has(p.id);
    const thumb = h('div', { class: 'thumb', style: { '--ar': String(p.aspect) } });
    if (known) thumb.append(h('img', { src: p.thumb, alt: '', loading: 'lazy' }));
    else views.pixelThumb(p).then((canvas) => thumb.prepend(cloneCanvas(canvas)), () => {});
    const flag = p.id === today.id ? 'Today' : known ? 'Studied' : null;
    if (flag) thumb.append(h('span', { class: 'badge' }, flag));
    return h('a', { class: 'library-card', href: p.id === today.id ? '#/' : `#/p/${p.id}` },
      thumb,
      h('strong', null, known ? p.title : `${SUBJECT_NAMES[p.subject]}, ${p.mood}`),
      h('span', { class: 'note' }, known ? p.artist : `${cap(p.color)} · ${DIFFICULTY[p.difficulty]}`));
  }

  function render() {
    const filter = FILTERS.find((f) => f.id === chosen);
    const list = app.paintings.filter(filter.test);
    grid.replaceChildren(...list.map(card));
    empty.hidden = list.length > 0;
  }

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter paintings' },
    FILTERS.map((f) => {
      const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(f.id === chosen), onClick: () => {
        chosen = f.id;
        chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
        render();
      } }, f.label);
      return b;
    }));

  render();
  const el = h('main', { class: 'screen library' },
    topbar(),
    h('div', { class: 'intro' }, h('span', { class: 'eyebrow' }, `${app.paintings.length} paintings · prototype set`), h('h1', null, 'Choose another')),
    chips, grid, empty);
  return { el, tab: 'library' };
}

// The cached thumbnail canvas can only sit in one place, so each card gets its own copy.
function cloneCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
