// Starts the app and swaps screens as the address changes.

import { app, todayPainting, environment } from './state.js';
import { h } from './ui.js';
import { allStudies } from './store.js';
import { tabs, sessionStrip } from './chrome.js';
import { studyScreen } from './study.js';
import { libraryScreen } from './library.js';
import { sessionScreen } from './session-screen.js';
import { revealScreen } from './reveal.js';
import { journalScreen } from './journal.js';
import { setupScreen } from './setup.js';

const root = document.getElementById('app');

const ROUTES = [
  [/^#\/?$/, () => studyScreen(todayPainting(), { today: true })],
  [/^#\/p\/([\w-]+)$/, (m) => {
    const painting = app.byId.get(m[1]);
    return painting ? studyScreen(painting, { today: painting.id === todayPainting().id }) : null;
  }],
  [/^#\/library$/, () => libraryScreen()],
  [/^#\/session$/, () => sessionScreen()],
  [/^#\/(?:reveal|study)\/([\w-]+)$/, (m) => revealScreen(m[1])],
  [/^#\/journal$/, () => journalScreen()],
  [/^#\/setup$/, () => setupScreen()],
];

let cleanup = null, turn = 0;

async function show() {
  const mine = ++turn;
  const hash = location.hash || '#/';
  let screen = null;
  for (const [pattern, make] of ROUTES) {
    const match = hash.match(pattern);
    if (match) { screen = await make(match); break; }
  }
  if (mine !== turn) { screen?.cleanup?.(); return; }      // the address changed again while this one loaded
  if (!screen) { location.replace('#/'); return; }
  cleanup?.();
  cleanup = screen.cleanup || null;
  document.querySelectorAll('.sheet-backdrop').forEach((n) => n.remove());
  document.body.classList.remove('sheet-open');
  root.replaceChildren(screen.el, ...(screen.hideTabs ? [] : [sessionStrip(), tabs(screen.tab)].filter(Boolean)));
  root.classList.toggle('no-tabs', !!screen.hideTabs);
  window.scrollTo(0, 0);
}

async function boot() {
  // On iPad a Home Screen app runs in a window whose buttons cover the top-left corner.
  const env = environment();
  if (env.ios && env.standalone && Math.min(screen.width, screen.height) >= 700) document.documentElement.classList.add('windowed');
  try {
    const res = await fetch('data/paintings.json');
    if (!res.ok) throw new Error(String(res.status));
    app.paintings = await res.json();
    app.paintings.forEach((p) => app.byId.set(p.id, p));
  } catch {
    root.replaceChildren(h('main', { class: 'screen' }, h('h1', null, 'Underpaint'), h('p', null, 'The paintings could not be loaded. Check your connection and reload.')));
    return;
  }
  try { app.studies = await allStudies(); } catch { app.studies = []; }
  window.addEventListener('hashchange', show);
  show();
}

boot();
