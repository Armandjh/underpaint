// The "send to your painting app" sheet: a palette file and the reference picture.
// Files are built as soon as the sheet opens, so each button can hand its file
// to the share sheet in the same tap.

import { h, icon, openSheet, toast } from './ui.js';
import { acoBytes, swatchesBytes } from './palette-files.js';
import { makeFile, deliver } from './share.js';
import { canvasBlob } from './imaging.js';
import { VIEW_NAMES } from './state.js';

const APPS = {
  procreate: {
    name: 'Procreate',
    palette: [
      'Tap Send palette and choose Save to Files (or Procreate, if the share sheet lists it).',
      'In Procreate open Colors, then Palettes. Tap + and choose New from file.',
    ],
    reference: [
      'Tap Save reference and choose Save Image. If that choice is missing, touch and hold the picture below and choose Save to Photos.',
      'In Procreate open Actions, then Canvas. Switch on Reference, tap Image, then Import Image.',
    ],
    drag: 'Working side by side? Drag the picture below straight onto your canvas.',
  },
  clip: {
    name: 'Clip Studio',
    palette: [
      'Tap Send palette and choose Save to Files.',
      'In Clip Studio open the Color Set palette, open its menu and choose Import color set.',
    ],
    reference: [
      'Tap Save reference and choose Save Image or Save to Files.',
      'In Clip Studio open Window, then Sub View, and import the picture. Sub View is not in the DEBUT edition.',
    ],
    drag: null,
  },
};

export function openExport({ target, colors, canvas, view, label }) {
  const spec = APPS[target];
  const safe = label.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  const files = { palette: null, aco: null, reference: null };
  let previewUrl = null;

  const send = async (file, what) => {
    if (!file) return;
    const how = await deliver(file);
    if (how === 'downloaded') toast(`${what} saved to your downloads`);
  };

  const paletteBtn = h('button', { type: 'button', class: 'btn', disabled: true, onClick: () => send(files.palette, 'Palette') }, icon('share', 18), 'Send palette');
  const referenceBtn = h('button', { type: 'button', class: 'btn', disabled: true, onClick: () => send(files.reference, 'Reference') }, icon('image', 18), 'Save reference');
  const acoBtn = target === 'procreate'
    ? h('button', { type: 'button', class: 'link-btn', disabled: true, onClick: () => send(files.aco, 'Palette') }, 'Palette won\'t import? Send it as an .aco file instead.')
    : null;
  const preview = h('img', { class: 'export-preview', alt: `${VIEW_NAMES[view]} reference picture`, draggable: 'true' });
  const figure = h('figure', { class: 'export-figure', hidden: true }, preview, spec.drag ? h('figcaption', null, spec.drag) : null);
  const steps = (title, lines) => h('div', { class: 'steps' }, h('h3', null, title), h('ol', null, lines.map((line) => h('li', null, line))));

  const body = h('div', { class: 'sheet-body' },
    h('div', { class: 'swatch-strip', 'aria-hidden': 'true' }, colors.map((c) => h('span', { style: { background: c.hex } }))),
    h('div', { class: 'pair' }, paletteBtn, referenceBtn),
    steps('Palette', spec.palette),
    steps('Reference picture', spec.reference),
    figure,
    acoBtn);

  openSheet({ title: `Send to ${spec.name}`, body, onClose: () => { if (previewUrl) URL.revokeObjectURL(previewUrl); } });

  (async () => {
    try {
      const aco = makeFile(acoBytes(colors), `${safe}.aco`);
      if (target === 'procreate') {
        files.palette = makeFile(await swatchesBytes(label, colors), `${safe}.swatches`);
        files.aco = aco;
        acoBtn.disabled = false;
      } else {
        files.palette = aco;
      }
      paletteBtn.disabled = false;
      const photo = view === 'original';
      const blob = await canvasBlob(canvas, photo ? 'image/jpeg' : 'image/png', 0.92);
      files.reference = makeFile(blob, `${safe}-${view}.${photo ? 'jpg' : 'png'}`, blob.type);
      previewUrl = URL.createObjectURL(blob);
      preview.src = previewUrl;
      figure.hidden = false;
      referenceBtn.disabled = false;
    } catch {
      toast('Could not prepare the files. Try again.');
    }
  })();
}
