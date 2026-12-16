// The parts every screen shares: the top bar, the tab bar, and the strip that
// shows a running session.

import { h, icon, logo } from './ui.js';
import { streak } from './state.js';
import * as session from './session.js';

export function topbar() {
  const n = streak();
  return h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/', 'aria-label': 'Underpaint, today\'s study' }, logo(28), h('span', { class: 'wordmark' }, 'Underpaint')),
    h('a', { class: 'streak', href: '#/journal', 'aria-label': `${n}-day streak. Open journal` }, icon('flame', 16), n ? `${n}-day streak` : 'Start a streak'));
}

const TABS = [
  { id: 'today', href: '#/', label: 'Today', icon: 'today' },
  { id: 'library', href: '#/library', label: 'Library', icon: 'grid' },
  { id: 'journal', href: '#/journal', label: 'Journal', icon: 'book' },
  { id: 'setup', href: '#/setup', label: 'Setup', icon: 'tune' },
];

export function tabs(current) {
  return h('nav', { class: 'tabs', 'aria-label': 'Main' },
    TABS.map((t) => h('a', { href: t.href, 'aria-current': t.id === current ? 'page' : null }, icon(t.icon, 22), h('span', null, t.label))));
}

export function clockText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Shown above the tab bar on every screen except the session itself.
export function sessionStrip() {
  if (!session.active()) return null;
  const time = h('strong', null, '');
  const el = h('a', { class: 'session-strip', href: '#/session' }, h('span', null, 'Study in progress'), time, h('span', { class: 'strip-go' }, 'Return', icon('arrow', 16)));
  const tick = () => {
    if (!session.active() || !el.isConnected) return clearInterval(timer);
    const left = session.remainingMs();
    time.textContent = left > 0 ? (session.isPaused() ? `${clockText(left)} paused` : clockText(left)) : 'Time\'s up';
  };
  const timer = setInterval(tick, 500);
  queueMicrotask(tick);
  return el;
}
