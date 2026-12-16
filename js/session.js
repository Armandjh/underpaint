// The study session: a timer that survives being hidden, and an optional bell.
//
// Time is always worked out from the clock (start time, minus pauses), never
// counted tick by tick, so it stays right when Safari freezes the page behind
// a full-screen painting app.
//
// The bell: a hidden page cannot wake itself, and a web page cannot schedule a
// notification. What does keep going in the background is audio that is
// already playing. So the bell is one long audio track, silence for the whole
// session and a chime at the end, started by the artist's tap on Start. The
// cost is that iPadOS pauses music from other apps while it plays.

import { readJSON, writeJSON } from './state.js';

const KEY = 'up.session';
let current = readJSON(KEY);

export const active = () => current;
const save = () => writeJSON(KEY, current);

export function start(spec) {
  disarmBell();
  current = {
    ...spec,
    startedAt: Date.now(),
    pausedAt: null,
    pausedMs: 0,
    peeks: 0,
    checks: [false, false, false],
    refHidden: false,
  };
  save();
  if (current.bell) armBell();
  return current;
}

export function elapsedMs(now = Date.now()) {
  return Math.max(0, (current.pausedAt ?? now) - current.startedAt - current.pausedMs);
}
export const remainingMs = (now = Date.now()) => current.plannedMs - elapsedMs(now);
export const isPaused = () => !!current?.pausedAt;
export const endsAt = () => current.startedAt + current.pausedMs + current.plannedMs;

export function pause() {
  if (!current || current.pausedAt) return;
  current.pausedAt = Date.now();
  save();
  bell.audio?.pause();
}

export function resume() {
  if (!current?.pausedAt) return;
  current.pausedMs += Date.now() - current.pausedAt;
  current.pausedAt = null;
  save();
  if (current.bell) armBell();
}

export function addMinutes(minutes) {
  current.plannedMs += minutes * 60000;
  save();
  if (current.bell && !current.pausedAt) armBell();
}

export function update(patch) {
  Object.assign(current, patch);
  save();
}

export function clear() {
  disarmBell();
  current = null;
  try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ }
}

// ---------- the bell track ----------

const RATE = 8000;   // samples per second; plenty for a bell, and keeps an hour of silence small
const bell = { audio: null, url: null, leadSec: 0, armedAt: 0, state: 'off' };   // off | armed | blocked
const listeners = new Set();
export const onBellChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const bellState = () => bell.state;
function setBellState(state) {
  if (bell.state === state) return;
  bell.state = state;
  listeners.forEach((fn) => fn(state));
}

function chime() {
  const strikes = [[659.25, 0], [880, 0.42], [1318.5, 0.84], [659.25, 2.6], [880, 3.02], [1318.5, 3.44]];
  const out = new Float32Array(Math.round(RATE * 6.2));
  for (const [freq, at] of strikes) {
    const from = Math.round(at * RATE);
    for (let i = from; i < out.length; i++) {
      const t = (i - from) / RATE;
      const attack = Math.min(1, t / 0.006);
      out[i] += attack * (Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 2.4) + 0.35 * Math.sin(4 * Math.PI * freq * t) * Math.exp(-t * 4)) * 0.3;
    }
  }
  return out;
}

export function bellTrack(leadSeconds) {
  const ring = chime();
  const lead = Math.max(0, Math.round(leadSeconds * RATE));
  const samples = lead + ring.length;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44, 44 + lead);                         // 8-bit silence
  for (let i = 0; i < ring.length; i++) bytes[44 + lead + i] = 128 + Math.round(Math.max(-1, Math.min(1, ring[i])) * 120);
  return new Blob([bytes], { type: 'audio/wav' });
}

// Must be called from a tap (Start, Resume, +5 min): Safari only lets audio start then.
export function armBell(leadSeconds = Math.max(0, remainingMs() / 1000), label = 'Study session') {
  disarmBell();
  const audio = new Audio();
  bell.url = URL.createObjectURL(bellTrack(leadSeconds));
  bell.audio = audio;
  bell.leadSec = leadSeconds;
  bell.armedAt = Date.now();
  audio.src = bell.url;
  audio.preload = 'auto';
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
  audio.addEventListener('pause', () => { if (bell.audio === audio && !audio.ended && current && !current.pausedAt) setBellState('blocked'); });
  audio.addEventListener('playing', () => { if (bell.audio === audio) setBellState('armed'); });
  audio.addEventListener('ended', () => { if (bell.audio === audio) setBellState('off'); });
  audio.play().then(() => setBellState('armed'), () => setBellState('blocked'));
  describeToSystem(label, leadSeconds);
  return audio;
}

// Shows the session in Control Center and on the lock screen, with time left.
function describeToSystem(label, leadSeconds) {
  const ms = navigator.mediaSession;
  if (!ms) return;
  try {
    ms.metadata = new MediaMetadata({ title: label, artist: 'Underpaint', album: 'The bell rings when time is up' });
    ms.setActionHandler('play', () => { if (current) resume(); else bell.audio?.play(); });
    ms.setActionHandler('pause', () => { if (current) pause(); else bell.audio?.pause(); });
    for (const action of ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack']) ms.setActionHandler(action, null);
    ms.setPositionState?.({ duration: leadSeconds + 6.2, position: 0, playbackRate: 1 });
  } catch { /* media session is a nicety */ }
}

// If iPadOS interrupted the track (a call, another app's audio), line it up with the clock again.
export function syncBell() {
  const audio = bell.audio;
  if (!audio || !current || current.pausedAt || audio.ended) return;
  const want = bell.leadSec - remainingMs() / 1000;
  if (want >= 0 && Math.abs(audio.currentTime - want) > 1.5) { try { audio.currentTime = want; } catch { /* not seekable yet */ } }
  if (audio.paused) audio.play().then(() => setBellState('armed'), () => setBellState('blocked'));
}

export function disarmBell() {
  if (bell.audio) { bell.audio.pause(); bell.audio.removeAttribute('src'); bell.audio.load(); }
  if (bell.url) URL.revokeObjectURL(bell.url);
  bell.audio = null; bell.url = null;
  try { if (navigator.mediaSession) navigator.mediaSession.metadata = null; } catch { /* fine */ }
  setBellState('off');
}
