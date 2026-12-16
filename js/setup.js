// Setup check: what this device and this way of opening Underpaint can do,
// a bell test, and a checklist for the three ways of painting beside it.
// The report can be copied out, so problems found on a real iPad come back
// as facts instead of memories.

import { app, environment, readJSON, writeJSON } from './state.js';
import { h, icon, segmented, toast } from './ui.js';
import { storageStatus, requestPersist } from './store.js';
import { makeFile, canShareFiles } from './share.js';
import * as session from './session.js';
import { topbar } from './chrome.js';
import { openInstallHelp } from './journal.js';

const SETUPS = [
  { id: 'side', title: 'Side by side', how: 'Underpaint in a narrow window next to your painting app. Check the reference is readable and the timer stays visible.' },
  { id: 'inside', title: 'Inside the painting app', how: 'Save a reference picture, load it in Procreate\'s Reference window or Clip Studio\'s Sub View, and paint full screen with the bell on.' },
  { id: 'second', title: 'Second device', how: 'Underpaint on a phone or laptop beside the iPad.' },
];
const KEY = 'up.setupReport';

export async function setupScreen() {
  const env = environment();
  const report = { bell: null, setups: {}, notes: '', ...readJSON(KEY, {}) };
  const save = () => writeJSON(KEY, report);
  let stopBellWatch = null, countdown = null;

  const shareTypes = [['picture', 'x.png', 'image/png'], ['Procreate palette', 'x.swatches'], ['.aco palette', 'x.aco'], ['backup file', 'x.json', 'application/json']];
  const shareOk = shareTypes.map(([what, name, type]) => [what, canShareFiles(makeFile(new Uint8Array([1]), name, type))]);
  const canShare = shareOk.every(([, ok]) => ok);

  // ---------- facts ----------
  const facts = h('dl', { class: 'facts' });
  async function renderFacts() {
    const st = await storageStatus();
    const row = (term, value, good) => [h('dt', null, term), h('dd', { class: good === true ? 'good' : good === false ? 'bad' : '' }, value)];
    const protect = env.standalone
      ? ['Kept. Home Screen apps are not cleared.', true]
      : env.ios ? ['At risk. Safari clears tabs after a week away.', false]
        : [st.persisted ? 'Kept by this browser.' : 'Kept until site data is cleared.', st.persisted ? true : null];
    facts.replaceChildren(
      ...row('Opened as', env.label),
      ...row('Window width', `${env.width} px${env.narrow ? ', narrow panel layout' : ''}`),
      ...row('Journal storage', protect[0], protect[1]),
      ...row('Sending files to apps', canShare ? 'Share sheet available.' : 'No share sheet here. Files are downloaded instead.', canShare ? true : null),
      ...row('Journal size', `${app.studies.length} ${app.studies.length === 1 ? 'study' : 'studies'}${st.usage ? `, about ${(st.usage / 1048576).toFixed(1)} MB on this device` : ''}`));
  }

  // ---------- bell test ----------
  const bellBox = h('div', { class: 'bell-test' });
  function renderBellTest(phase = 'idle', left = 0) {
    const verdict = report.bell == null ? null : h('p', { class: `note ${report.bell ? 'good' : 'bad'}` }, report.bell ? 'Last test: you heard the bell.' : 'Last test: no bell heard.');
    if (session.active()) {
      bellBox.replaceChildren(...[h('p', { class: 'note' }, 'A study is running. Finish it before testing the bell.'), verdict].filter(Boolean));
    } else if (phase === 'running') {
      bellBox.replaceChildren(
        h('p', { class: 'bell-count' }, `Rings in ${left} s`),
        h('p', { class: 'note' }, 'Switch to your painting app now, full screen. You should hear the bell twice.'));
    } else if (phase === 'ask') {
      const answer = (heard) => { report.bell = heard; save(); session.disarmBell(); renderBellTest(); };
      bellBox.replaceChildren(
        h('strong', null, 'Did you hear the bell while Underpaint was hidden?'),
        h('div', { class: 'pair' },
          h('button', { type: 'button', class: 'btn', onClick: () => answer(true) }, 'Yes'),
          h('button', { type: 'button', class: 'btn', onClick: () => answer(false) }, 'No')));
    } else {
      bellBox.replaceChildren(...[
        h('button', { type: 'button', class: 'btn', onClick: runBellTest }, icon('bell', 18), 'Run a 20-second bell test'),
        h('p', { class: 'note' }, 'The bell pauses music from other apps. Without it, the timer still keeps exact time and shows when you return.'),
        verdict].filter(Boolean));
    }
  }
  function runBellTest() {
    const endsAt = Date.now() + 20000;
    session.armBell(20, 'Bell test');
    clearInterval(countdown);
    const step = () => {
      const left = Math.ceil((endsAt - Date.now()) / 1000);
      if (left > 0) return renderBellTest('running', left);
      clearInterval(countdown);
      setTimeout(() => renderBellTest('ask'), left > -7 ? 6500 : 0);     // let the chime finish if we are watching
    };
    countdown = setInterval(step, 500);
    step();
  }

  // ---------- the three setups ----------
  function setupCard(s) {
    return h('div', { class: 'card setup-card' },
      h('strong', null, s.title),
      h('p', { class: 'note' }, s.how),
      segmented({
        label: `${s.title} result`,
        value: report.setups[s.id] || 'untried',
        options: [{ value: 'untried', label: 'Not tried' }, { value: 'works', label: 'Works' }, { value: 'problem', label: 'Problem' }],
        onChange: (v) => { report.setups[s.id] = v; save(); },
      }));
  }
  const notes = h('textarea', { class: 'notes', rows: '3', placeholder: 'What went wrong, and in which setup?', 'aria-label': 'Notes', onInput: () => { report.notes = notes.value; save(); } });
  notes.value = report.notes;

  async function copyReport() {
    const st = await storageStatus();
    const lines = [
      'Underpaint setup report',
      `Date: ${new Date().toLocaleString()}`,
      `Opened as: ${env.label}`,
      `Window: ${window.innerWidth} x ${window.innerHeight} px`,
      `Browser: ${navigator.userAgent}`,
      `Storage persisted: ${st.persisted}`,
      `Share sheet: ${shareOk.map(([what, ok]) => `${what} ${ok ? 'yes' : 'no'}`).join(', ')}`,
      `Bell test: ${report.bell == null ? 'not run' : report.bell ? 'heard' : 'not heard'}`,
      ...SETUPS.map((s) => `${s.title}: ${report.setups[s.id] || 'untried'}`),
      `Studies in journal: ${app.studies.length}`,
      `Notes: ${report.notes || 'none'}`,
    ];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Report copied'); } catch { toast('Could not copy. Select the text in Notes instead.'); }
  }

  await renderFacts();
  renderBellTest();
  const el = h('main', { class: 'screen setup' },
    topbar(),
    h('div', { class: 'intro' }, h('span', { class: 'eyebrow' }, 'Prototype · milestone 1'), h('h1', null, 'Setup check')),
    h('section', { class: 'block' }, h('h2', null, 'This device'), facts,
      env.ios && !env.standalone ? h('button', { type: 'button', class: 'btn', onClick: openInstallHelp }, 'Add Underpaint to your Home Screen') : null,
      !env.ios && !env.standalone ? h('button', { type: 'button', class: 'link-btn', onClick: async () => { toast((await requestPersist()) ? 'This browser will keep the journal.' : 'The browser did not promise to keep it.'); renderFacts(); } }, 'Ask this browser to keep the journal') : null),
    h('section', { class: 'block' }, h('h2', null, 'Bell when hidden'), bellBox),
    h('section', { class: 'block' }, h('h2', null, 'Three ways to paint beside it'), SETUPS.map(setupCard), notes,
      h('button', { type: 'button', class: 'btn', onClick: copyReport }, 'Copy report')),
    h('section', { class: 'block' }, h('h2', null, 'The paintings'),
      h('p', { class: 'note' }, 'Every painting comes from the Art Institute of Chicago\'s public-domain collection and is stored with the app. Each is credited by title and artist once you finish its study.')));

  stopBellWatch = session.onBellChange((state) => { if (state === 'blocked' && countdown) toast('The browser stopped the bell.'); });
  return { el, tab: 'setup', cleanup: () => { clearInterval(countdown); stopBellWatch?.(); if (!session.active()) session.disarmBell(); } };
}
