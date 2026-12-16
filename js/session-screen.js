// The running session: the clock, the reference, peek, and finishing.

import { app, fmtTime, VIEW_NAMES } from './state.js';
import { h, icon, segmented, toast } from './ui.js';
import { createStage } from './stage.js';
import * as views from './views.js';
import * as session from './session.js';
import { putStudy, requestPersist } from './store.js';
import { openExport } from './export.js';
import { clockText } from './chrome.js';

const PASSES = {
  pixels: ['Block in the big color shapes', 'Find where the light hits', 'Invent your own subject'],
  values: ['Mass in the darkest shapes', 'Place the lights', 'Bridge them with the middle tones'],
  simple: ['Block in the big shapes', 'Match each color group', 'Decide which edges stay sharp'],
};

export async function sessionScreen() {
  const s = session.active();
  const painting = s && app.byId.get(s.paintingId);
  if (!painting) { session.clear(); location.replace('#/'); return { el: h('main') }; }
  const img = await views.source(painting);
  let peeking = false, timeUp = false;

  // ---------- clock ----------
  const clock = h('span', { class: 'clock', role: 'timer' });
  const fill = h('div', { class: 'progress-fill' });
  const status = h('p', { class: 'session-status' });
  const pauseBtn = h('button', { type: 'button', class: 'btn', onClick: () => { session.isPaused() ? session.resume() : session.pause(); tick(); } });
  const plusBtn = h('button', { type: 'button', class: 'btn', onClick: () => { session.addMinutes(5); tick(); } }, '+5 min');

  // ---------- bell ----------
  const bellRow = h('div', { class: 'bell-row', hidden: true });
  function renderBell() {
    if (!s.bell || timeUp) { bellRow.hidden = true; return; }
    bellRow.hidden = false;
    if (session.isPaused()) bellRow.replaceChildren(icon('bell', 16), h('span', null, 'Bell paused with the timer.'));
    else if (session.bellState() === 'armed') bellRow.replaceChildren(icon('bell', 16), h('span', null, 'Bell set. It rings even if Underpaint is hidden.'));
    else bellRow.replaceChildren(icon('alert', 16), h('span', null, 'The bell is off.'),
      h('button', { type: 'button', class: 'link-btn', onClick: () => { session.armBell(); } }, 'Turn it back on'));
  }
  const stopBell = session.onBellChange(renderBell);

  // ---------- reference ----------
  const stage = createStage();
  stage.el.style.setProperty('--ar', String(painting.aspect));
  const badge = stage.overlay(h('span', { class: 'badge' }));
  const hiddenNote = h('div', { class: 'ref-hidden', hidden: true }, h('p', { class: 'veil-title' }, 'Reference hidden'), h('p', { class: 'veil-sub' }, 'Paint from memory for a while.'));
  function drawRef() {
    stage.show(views.viewCanvas(painting, img, s.crop, peeking ? 'original' : s.view, s));
    badge.textContent = peeking ? 'Peeking at the original' : VIEW_NAMES[s.view];
    stage.el.hidden = s.refHidden && !peeking;
    hiddenNote.hidden = !s.refHidden || peeking;
  }
  const eyeBtn = h('button', { type: 'button', class: 'icon-btn', onClick: () => { session.update({ refHidden: !s.refHidden }); renderEye(); drawRef(); } });
  function renderEye() {
    eyeBtn.replaceChildren(icon(s.refHidden ? 'eyeOff' : 'eye'));
    eyeBtn.setAttribute('aria-label', s.refHidden ? 'Show reference' : 'Hide reference');
  }

  const viewSeg = segmented({
    label: 'Reference view',
    value: s.view,
    options: [{ value: 'pixels', label: 'Pixels' }, { value: 'simple', label: 'Simplified' }, { value: 'values', label: 'Values' }],
    onChange: (v) => { session.update({ view: v }); renderPasses(); drawRef(); },
  });

  const peekBtn = h('button', { type: 'button', class: 'btn peek' }, icon('eye', 18), 'Hold to peek');
  const peekCount = h('span', { class: 'note' });
  const renderPeeks = () => { peekCount.textContent = s.peeks ? `${s.peeks} ${s.peeks === 1 ? 'peek' : 'peeks'} so far` : 'No peeks yet'; };
  const peekOn = (e) => {
    if (peeking || (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter')) return;
    if (e.type === 'keydown') e.preventDefault();
    peeking = true;
    session.update({ peeks: s.peeks + 1 });
    renderPeeks(); drawRef();
  };
  const peekOff = () => { if (peeking) { peeking = false; drawRef(); } };
  peekBtn.addEventListener('pointerdown', peekOn);
  peekBtn.addEventListener('keydown', peekOn);
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) peekBtn.addEventListener(type, peekOff);
  peekBtn.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- passes ----------
  const passes = h('div', { class: 'passes' });
  function renderPasses() {
    passes.replaceChildren(...PASSES[s.view].map((text, i) => {
      const box = h('input', { type: 'checkbox', onChange: () => { const checks = [...s.checks]; checks[i] = box.checked; session.update({ checks }); row.classList.toggle('done', box.checked); } });
      box.checked = !!s.checks[i];
      const row = h('label', { class: `pass${s.checks[i] ? ' done' : ''}` }, box, h('span', null, text));
      return row;
    }));
  }

  // ---------- finish ----------
  const finishBtn = h('button', { type: 'button', class: 'btn primary', onClick: finish }, 'Finish and reveal the original');
  async function finish() {
    finishBtn.disabled = true;
    const now = Date.now();
    const study = {
      id: `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      paintingId: painting.id,
      startedAt: s.startedAt,
      finishedAt: now,
      plannedMin: Math.round(s.plannedMs / 60000),
      activeSec: Math.round(Math.min(session.elapsedMs(now), s.plannedMs) / 1000),
      view: s.view, blocks: s.blocks, tones: s.tones, colors: s.colors,
      crop: s.crop,
      peeks: s.peeks,
      guessed: null,
      image: null, imageType: null,
    };
    try {
      await putStudy(study);
    } catch {
      finishBtn.disabled = false;
      toast('Could not save the study. Try again.');
      return;
    }
    app.studies.unshift(study);
    requestPersist();
    session.clear();
    app.freshReveal = study.id;
    location.hash = `#/reveal/${study.id}`;
  }

  function discard() {
    if (!confirm('End this session without saving it?')) return;
    session.clear();
    location.hash = '#/';
  }

  function sendTo(target) {
    openExport({
      target, view: s.view,
      colors: views.palette(painting, img, s.crop, 8),
      canvas: views.viewCanvas(painting, img, s.crop, s.view, s),
      label: `Underpaint ${new Date(s.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
    });
  }

  // ---------- ticking ----------
  function tick() {
    if (!session.active()) return;          // the session was just finished or ended
    const left = session.remainingMs();
    clock.textContent = clockText(left);
    fill.style.width = `${Math.min(100, Math.max(0, (session.elapsedMs() / s.plannedMs) * 100)).toFixed(1)}%`;
    const paused = session.isPaused();
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    const wasUp = timeUp;
    timeUp = left <= 0;
    pauseBtn.disabled = timeUp;
    el.classList.toggle('time-up', timeUp);
    if (timeUp) {
      status.textContent = `Time's up. Finished at ${fmtTime(session.endsAt())}.`;
      finishBtn.textContent = 'Reveal the original';
    } else {
      status.textContent = paused ? 'Paused' : `Ends at ${fmtTime(Date.now() + left)}`;
      finishBtn.textContent = 'Finish and reveal the original';
    }
    document.title = timeUp ? 'Time\'s up · Underpaint' : `${clockText(left)} · Underpaint`;
    if (wasUp !== timeUp || paused !== lastPaused) { lastPaused = paused; renderBell(); }
  }
  let lastPaused = null;
  const onVisible = () => { if (!document.hidden) { tick(); session.syncBell(); } };

  const el = h('main', { class: 'screen session' },
    h('header', { class: 'session-head' },
      h('a', { class: 'icon-btn', href: '#/', 'aria-label': 'Back to today. The session keeps running.' }, icon('back')),
      h('span', { class: 'session-title' }, 'Study session'),
      eyeBtn),
    h('div', { class: 'cols' },
      h('section', { class: 'timer', 'aria-label': 'Timer' },
        clock,
        h('div', { class: 'progress' }, fill),
        status,
        h('div', { class: 'pair' }, pauseBtn, plusBtn),
        bellRow),
      h('section', { class: 'card viewer', 'aria-label': 'Reference' },
        stage.el, hiddenNote, viewSeg,
        h('div', { class: 'control-row' }, peekCount, peekBtn)),
      h('div', { class: 'side' },
        h('section', { class: 'block' }, h('h2', null, 'Your three passes'), passes),
        h('section', { class: 'block' },
          h('div', { class: 'pair' },
            h('button', { type: 'button', class: 'btn', onClick: () => sendTo('procreate') }, icon('download', 18), 'Procreate'),
            h('button', { type: 'button', class: 'btn', onClick: () => sendTo('clip') }, icon('download', 18), 'Clip Studio')),
          finishBtn,
          h('button', { type: 'button', class: 'link-btn center', onClick: discard }, 'End without saving')))));

  renderEye(); renderPasses(); renderPeeks(); drawRef(); tick(); renderBell();
  const timer = setInterval(tick, 250);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onVisible);

  return {
    el,
    hideTabs: true,
    cleanup: () => {
      clearInterval(timer);
      stopBell();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
      stage.destroy();
      document.title = 'Underpaint';
    },
  };
}
