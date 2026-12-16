// After a study: the original is revealed, the artist adds their painting,
// and the two sit side by side. Also used to reopen a study from the journal.

import { app, streak, fmtDate, viewSummary, studyLength } from './state.js';
import { h, icon, toast } from './ui.js';
import * as im from './imaging.js';
import * as views from './views.js';
import { putStudy, deleteStudy } from './store.js';
import { makeFile, deliver } from './share.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function revealScreen(id) {
  const study = app.studies.find((s) => s.id === id);
  const painting = study && app.byId.get(study.paintingId);
  if (!painting) { location.replace('#/journal'); return { el: h('main') }; }
  const fresh = app.freshReveal === id;
  app.freshReveal = null;
  let alive = true;
  const urls = [];

  const img = await views.source(painting);
  const original = views.viewCanvas(painting, img, study.crop, 'original', study);
  const reference = views.viewCanvas(painting, img, study.crop, study.view, study);

  // ---------- the reveal ----------
  const display = im.makeCanvas(original.width, original.height);
  display.className = 'reveal-canvas';
  display.setAttribute('role', 'img');
  display.setAttribute('aria-label', `${painting.title} by ${painting.artist}`);
  const ctx = display.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function animate() {
    ctx.drawImage(reference, 0, 0, display.width, display.height);
    await wait(500);
    ctx.imageSmoothingEnabled = false;
    for (const step of views.revealSteps(painting, img, study.crop, study.view === 'pixels' ? study.blocks : 10)) {
      if (!alive) return;
      ctx.drawImage(step, 0, 0, display.width, display.height);
      await wait(150);
    }
    ctx.imageSmoothingEnabled = true;
    const began = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        const k = Math.min(1, (now - began) / 500);
        ctx.globalAlpha = k;
        ctx.drawImage(original, 0, 0);
        if (k < 1 && alive) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
    ctx.globalAlpha = 1;
    ctx.drawImage(original, 0, 0);
  }
  if (fresh && !calm) animate(); else ctx.drawImage(original, 0, 0);

  // ---------- your study ----------
  const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: addImage });
  const slot = h('div', { class: 'slot' });
  const shareBtn = h('button', { type: 'button', class: 'btn', disabled: true, onClick: shareSideBySide }, icon('share', 18), 'Share side by side');
  let studyCanvas = null, shareFile = null;

  async function loadStudyImage() {
    if (!study.image) return null;
    const url = URL.createObjectURL(new Blob([study.image], { type: study.imageType || 'image/jpeg' }));
    urls.push(url);
    return { url, img: await im.loadImage(url) };
  }

  async function renderSlot() {
    const mine = await loadStudyImage().catch(() => null);
    if (!mine) {
      studyCanvas = null; shareFile = null; shareBtn.disabled = true;
      slot.replaceChildren(h('button', { type: 'button', class: 'slot-add', onClick: () => picker.click() }, icon('plus', 22), h('span', null, 'Add your painting'), h('small', null, 'Export it from your painting app to Photos first')));
      return;
    }
    studyCanvas = im.cropCanvas(mine.img, im.FULL, 1400);
    slot.replaceChildren(
      h('img', { src: mine.url, alt: 'Your study' }),
      h('button', { type: 'button', class: 'pill-btn slot-replace', onClick: () => picker.click() }, 'Replace'));
    buildShare();
  }

  async function addImage() {
    const file = picker.files && picker.files[0];
    picker.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const shrunk = im.cropCanvas(await im.loadImage(url), im.FULL, 1600);
      const blob = await im.canvasBlob(shrunk, 'image/jpeg', 0.88);
      study.image = await blob.arrayBuffer();
      study.imageType = 'image/jpeg';
      await putStudy(study);
      await renderSlot();
      toast('Added to your journal');
    } catch {
      toast('That picture could not be opened.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // One picture holding the original and the study, ready before the button is tapped.
  async function buildShare() {
    if (!studyCanvas) return;
    const cell = 960, gap = 40, pad = 60, caption = 110;
    const fitH = (c) => Math.round((cell * c.height) / c.width);
    const rowH = Math.max(fitH(original), fitH(studyCanvas));
    const sheet = im.makeCanvas(pad * 2 + cell * 2 + gap, pad * 2 + rowH + caption);
    const g = sheet.getContext('2d');
    g.fillStyle = '#121214';
    g.fillRect(0, 0, sheet.width, sheet.height);
    g.imageSmoothingQuality = 'high';
    [original, studyCanvas].forEach((c, i) => g.drawImage(c, pad + i * (cell + gap), pad + (rowH - fitH(c)) / 2, cell, fitH(c)));
    g.fillStyle = '#F2F0EB';
    g.font = '600 34px system-ui, sans-serif';
    g.fillText(`${painting.title}, ${painting.artist}`, pad, pad + rowH + 58, cell * 2 + gap);
    g.fillStyle = '#A6A3A0';
    g.font = '28px system-ui, sans-serif';
    g.fillText(`Study, ${studyLength(study)} · Underpaint`, pad, pad + rowH + 100);
    const blob = await im.canvasBlob(sheet, 'image/jpeg', 0.9);
    shareFile = makeFile(blob, `underpaint-study-${new Date(study.finishedAt).toISOString().slice(0, 10)}.jpg`, 'image/jpeg');
    shareBtn.disabled = false;
  }
  async function shareSideBySide() {
    if (shareFile && (await deliver(shareFile)) === 'downloaded') toast('Saved to your downloads');
  }

  // ---------- guess ----------
  const guessCard = h('div', { class: 'card guess' });
  function renderGuess() {
    if (study.guessed == null) {
      const answer = async (yes) => { study.guessed = yes; await putStudy(study); renderGuess(); };
      guessCard.replaceChildren(
        h('strong', null, 'Did you guess the subject?'),
        h('div', { class: 'pair' },
          h('button', { type: 'button', class: 'btn', onClick: () => answer(true) }, 'Yes, nailed it'),
          h('button', { type: 'button', class: 'btn', onClick: () => answer(false) }, 'Not even close')));
    } else {
      const n = streak();
      guessCard.replaceChildren(h('div', { class: 'guess-done' }, icon('flame', 22),
        h('div', null, h('strong', null, `${n}-day streak`), h('span', { class: 'note' }, study.guessed ? 'Logged: you guessed it. Nice eye.' : 'Logged: your version is all yours.'))));
    }
  }

  async function remove() {
    if (!confirm('Delete this study from your journal? This cannot be undone.')) return;
    await deleteStudy(study.id);
    app.studies = app.studies.filter((s) => s.id !== study.id);
    location.hash = '#/journal';
  }

  const detail = [viewSummary(study), study.crop ? 'cropped' : null, study.peeks ? `${study.peeks} ${study.peeks === 1 ? 'peek' : 'peeks'}` : 'no peeks'].filter(Boolean).join(' · ');
  const el = h('main', { class: 'screen reveal' },
    h('header', { class: 'reveal-head' },
      h('div', { class: 'intro' },
        h('span', { class: 'eyebrow' }, fresh ? `Study complete · ${studyLength(study)}` : `${fmtDate(study.finishedAt)} · ${studyLength(study)}`),
        h('h1', null, fresh ? 'Here\'s the original' : painting.title)),
      h('a', { class: 'icon-btn', href: fresh ? '#/' : '#/journal', 'aria-label': 'Close' }, icon('close'))),
    h('div', { class: 'cols' },
      h('figure', { class: 'reveal-figure' },
        h('div', { class: 'reveal-frame', style: { '--ar': String(original.width / original.height) } }, display),
        h('figcaption', null,
          h('strong', null, painting.title),
          h('span', { class: 'note' }, `${painting.artist}, ${painting.date} · ${painting.credit} · Public domain`),
          h('a', { class: 'note', href: painting.source, target: '_blank', rel: 'noopener' }, 'See it at the museum'))),
      h('div', { class: 'side' },
        h('div', { class: 'two-up' },
          h('div', null, h('span', { class: 'label' }, 'Your study'), slot),
          h('div', null, h('span', { class: 'label' }, 'Your reference'), h('div', { class: 'slot' }, im.copyCanvas(reference, 700)))),
        h('p', { class: 'note' }, detail),
        guessCard,
        h('div', { class: 'pair actions' }, shareBtn, h('a', { class: 'btn primary small', href: '#/journal' }, fresh ? 'Save to journal' : 'Back to journal')),
        h('button', { type: 'button', class: 'link-btn center', onClick: remove }, 'Delete this study'),
        picker)));

  renderGuess();
  renderSlot();
  return { el, hideTabs: true, cleanup: () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); } };
}
