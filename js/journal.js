// The journal: streak, past studies, and keeping them safe.
//
// Safari clears a site's saved data after about a week without a visit. Apps
// added to the Home Screen are exempt, but they start with empty storage of
// their own. So the journal offers one backup file that can be saved to Files
// and restored anywhere, and tells the artist plainly where they stand.

import { app, settings, saveSettings, streak, environment, fmtDate, daysAgo, viewSummary, studyLength } from './state.js';
import { h, icon, toast, openSheet } from './ui.js';
import { allStudies, backupBlob, restoreBackup, requestPersist } from './store.js';
import { makeFile, deliver } from './share.js';
import { topbar } from './chrome.js';

export function openInstallHelp() {
  openSheet({
    title: 'Add to Home Screen',
    body: h('div', { class: 'sheet-body' },
      h('p', null, 'Opened from the Home Screen, Underpaint keeps its journal for good. Safari tabs can lose theirs after a week away.'),
      h('div', { class: 'steps' }, h('ol', null,
        h('li', null, 'If you already have studies here, tap Back up journal first and save the file.'),
        h('li', null, 'In Safari, tap the Share button, then Add to Home Screen.'),
        h('li', null, 'Open Underpaint from the Home Screen. It starts empty.'),
        h('li', null, 'Go to Journal, tap Restore, and pick the backup file.'))),
      h('p', { class: 'note' }, 'On iPad the Home Screen app opens in its own window, so it can still sit beside your painting app.')),
  });
}

export async function journalScreen() {
  const urls = [];
  const env = environment();
  const el = h('main', { class: 'screen journal' });

  async function backUp() {
    const stamp = new Date().toISOString().slice(0, 10);
    const file = makeFile(backupBlob(app.studies, settings), `underpaint-journal-${stamp}.json`, 'application/json');
    const how = await deliver(file);
    if (how === 'cancelled') return;
    saveSettings({ lastBackupAt: Date.now() });
    toast(how === 'downloaded' ? 'Backup saved to your downloads' : 'Backup file sent');
    render();
  }

  const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onChange: async () => {
    const file = picker.files && picker.files[0];
    picker.value = '';
    if (!file) return;
    try {
      const { added, skipped } = await restoreBackup(file);
      app.studies = await allStudies();
      requestPersist();
      toast(added ? `Restored ${added} ${added === 1 ? 'study' : 'studies'}` : skipped ? 'Those studies are already here' : 'That backup is empty');
      render();
    } catch (err) {
      toast(err.message || 'That file could not be read.');
    }
  } });

  function safetyCard() {
    const pending = app.studies.filter((s) => s.finishedAt > settings.lastBackupAt).length;
    const atRisk = env.ios && !env.standalone;
    let title, text;
    if (atRisk) {
      title = 'This journal lives in a Safari tab';
      text = 'Safari clears a site\'s saved data after about a week without a visit. Adding Underpaint to your Home Screen stops that. Keep a backup file either way.';
    } else if (env.standalone) {
      title = 'This journal is stored on this device';
      text = 'Home Screen apps keep their data. A backup file still covers you if the app is removed or you change devices.';
    } else {
      title = 'This journal is stored in this browser';
      text = 'Clearing the browser\'s site data removes it. A backup file keeps it safe and moves it to another device.';
    }
    const last = settings.lastBackupAt ? `Last backup ${daysAgo(settings.lastBackupAt)}` : 'Never backed up';
    const state = !app.studies.length ? 'Nothing to back up yet' : pending ? `${last} · ${pending} ${pending === 1 ? 'study' : 'studies'} not in it` : `${last} · up to date`;
    return h('section', { class: `card safety${atRisk && app.studies.length ? ' warn' : ''}` },
      h('div', { class: 'safety-head' }, icon(atRisk ? 'alert' : 'shield', 20), h('strong', null, title)),
      h('p', { class: 'note' }, text),
      h('p', { class: 'safety-state' }, state),
      h('div', { class: 'pair' },
        h('button', { type: 'button', class: 'btn', disabled: !app.studies.length, onClick: backUp }, icon('share', 18), 'Back up journal'),
        h('button', { type: 'button', class: 'btn', onClick: () => picker.click() }, icon('download', 18), 'Restore')),
      atRisk ? h('button', { type: 'button', class: 'link-btn', onClick: openInstallHelp }, 'How to add Underpaint to your Home Screen') : null);
  }

  function entry(s) {
    const p = app.byId.get(s.paintingId);
    if (!p) return null;
    let src = p.thumb;
    if (s.image) { src = URL.createObjectURL(new Blob([s.image], { type: s.imageType || 'image/jpeg' })); urls.push(src); }
    return h('a', { class: 'entry', href: `#/study/${s.id}` },
      h('img', { src, alt: '', loading: 'lazy' }),
      h('div', null,
        h('strong', null, p.title),
        h('span', { class: 'note' }, `${fmtDate(s.finishedAt)} · ${studyLength(s)} · ${viewSummary(s)}`),
        h('span', { class: 'note' }, s.image ? 'Your painting added' : 'No painting added yet')),
      icon('arrow', 18));
  }

  function render() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const n = streak(), minutes = Math.round(app.studies.reduce((sum, s) => sum + (s.activeSec || 0), 0) / 60);
    el.replaceChildren(
      topbar(),
      h('div', { class: 'intro' }, h('span', { class: 'eyebrow' }, 'Your practice'), h('h1', null, 'Journal')),
      h('section', { class: 'stats' },
        h('div', { class: 'stat' }, h('strong', null, String(n)), h('span', null, 'day streak')),
        h('div', { class: 'stat' }, h('strong', null, String(app.studies.length)), h('span', null, app.studies.length === 1 ? 'study' : 'studies')),
        h('div', { class: 'stat' }, h('strong', null, String(minutes)), h('span', null, minutes === 1 ? 'minute painted' : 'minutes painted'))),
      safetyCard(),
      app.studies.length
        ? h('section', { class: 'entries', 'aria-label': 'Past studies' }, app.studies.map(entry))
        : h('section', { class: 'empty' }, h('p', null, 'Your finished studies will collect here.'), h('a', { class: 'btn', href: '#/' }, 'Go to today\'s painting')),
      picker);
  }

  render();
  return { el, tab: 'journal', cleanup: () => urls.forEach((u) => URL.revokeObjectURL(u)) };
}
