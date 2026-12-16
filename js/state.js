// Shared app state and the small facts every screen needs.

export const app = {
  paintings: [],
  byId: new Map(),
  studies: [],          // newest first, loaded from the journal at start
  freshReveal: null,    // id of the study that just finished, for the reveal animation
};

export function readJSON(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

const DEFAULTS = {
  view: 'pixels',     // pixels | simple | values | original
  blocks: 12,         // 8 | 12 | 20 blocks wide
  tones: 5,           // 3 | 5 | 7
  colors: 10,         // 8 | 10 | 12
  paletteCount: 8,    // 6 | 8 | 10
  minutes: 30,        // 15 | 30 | 60
  bell: false,        // ring at the end, even when hidden
  lastBackupAt: 0,
};

export const settings = { ...DEFAULTS, ...readJSON('up.settings', {}) };

export function saveSettings(patch) {
  Object.assign(settings, patch);
  writeJSON('up.settings', settings);
}

// ---------- days and streaks ----------

export function dayNumber(ts = Date.now()) {
  const d = new Date(ts);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}

export function todayPainting() {
  return app.paintings[dayNumber() % app.paintings.length];
}

export function streak() {
  const days = new Set(app.studies.map((s) => dayNumber(s.finishedAt)));
  let day = dayNumber();
  if (!days.has(day)) day -= 1;      // today's study is still to come; yesterday keeps the streak alive
  let count = 0;
  while (days.has(day)) { count++; day--; }
  return count;
}

export const studiedIds = () => new Set(app.studies.map((s) => s.paintingId));

export const fmtDate = (ts, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(ts).toLocaleDateString(undefined, opts);
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function daysAgo(ts) {
  const n = dayNumber() - dayNumber(ts);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

// ---------- where the app is running ----------

export function environment() {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return {
    ios,
    standalone,
    label: standalone ? 'Home Screen app' : ios ? 'Safari tab' : 'Browser tab',
    width: Math.round(window.innerWidth),
    narrow: window.innerWidth < 500,
  };
}

export const VIEW_NAMES = { pixels: 'Pixels', simple: 'Simplified', values: 'Values', original: 'Original' };
export const SUBJECT_NAMES = { landscape: 'Landscape', interior: 'Interior', figures: 'Figures', 'still life': 'Still life', portrait: 'Portrait', city: 'City' };
export const DIFFICULTY = ['', 'Easy', 'Medium', 'Hard'];

// Time actually spent painting, which is shorter than planned when a study ends early.
export function studyLength(s) {
  const min = Math.round((s.activeSec ?? s.plannedMin * 60) / 60);
  return min < 1 ? 'under 1 min' : `${min} min`;
}

export function viewSummary(s) {
  if (s.view === 'pixels') return `Pixels, ${s.blocks} wide`;
  if (s.view === 'values') return `Values, ${s.tones} tones`;
  if (s.view === 'simple') return `Simplified, ${s.colors} colors`;
  return 'Original';
}
