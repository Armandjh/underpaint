// The journal lives on the artist's own device (IndexedDB). Safari may clear a
// site's storage after a week without a visit, and a Home Screen app starts
// with empty storage, so the journal can also be written to and read back from
// one backup file.

const DB_NAME = 'underpaint';
let opening;

function db() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('studies', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run(mode, work) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('studies', mode);
    const req = work(tx.objectStore('studies'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export async function allStudies() {
  const list = await run('readonly', (s) => s.getAll());
  return list.sort((a, b) => b.finishedAt - a.finishedAt);
}
export const putStudy = (study) => run('readwrite', (s) => s.put(study));
export const deleteStudy = (id) => run('readwrite', (s) => s.delete(id));

// ---------- protection ----------

export async function storageStatus() {
  const st = navigator.storage;
  if (!st) return { supported: false, persisted: null, usage: null };
  let persisted = null, usage = null;
  try { persisted = st.persisted ? await st.persisted() : null; } catch { /* not available */ }
  try { usage = (await st.estimate()).usage ?? null; } catch { /* not available */ }
  return { supported: true, persisted, usage };
}

export async function requestPersist() {
  try { return !!(await navigator.storage?.persist?.()); } catch { return false; }
}

// ---------- backup file ----------

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

export function backupBlob(studies, settings) {
  const payload = {
    app: 'underpaint',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings,
    studies: studies.map((s) => ({ ...s, image: s.image ? toBase64(s.image) : null })),
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

// Adds every study the device does not already have. Nothing is overwritten.
export async function restoreBackup(file) {
  let payload;
  try { payload = JSON.parse(await file.text()); } catch { throw new Error('That file is not an Underpaint backup.'); }
  if (!payload || payload.app !== 'underpaint' || !Array.isArray(payload.studies)) throw new Error('That file is not an Underpaint backup.');
  const have = new Set((await allStudies()).map((s) => s.id));
  let added = 0;
  for (const s of payload.studies) {
    if (!s || !s.id || !s.paintingId || !s.finishedAt || have.has(s.id)) continue;
    await putStudy({ ...s, image: s.image ? fromBase64(s.image) : null });
    added++;
  }
  return { added, skipped: payload.studies.length - added };
}
