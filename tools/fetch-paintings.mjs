// Downloads the curated paintings once, so the app serves them from its own
// storage and never calls the museum live.
//
//   node tools/fetch-paintings.mjs
//
// Reads tools/curation.json (the hand-picked list and its tags), checks each
// work is public domain with the Art Institute of Chicago, saves a full image
// and a thumbnail into paintings/, and writes data/paintings.json.
// The order in curation.json is the order of the daily rotation.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const HEADERS = { 'AIC-User-Agent': 'art-study-prototype' };
const FULL_WIDTH = 1686;   // enough to zoom on an iPad
const THUMB_WIDTH = 240;
const root = new URL('../', import.meta.url);

const curation = JSON.parse(await readFile(new URL('curation.json', import.meta.url), 'utf8'));
const ids = curation.map((c) => c.aicId);
const fields = 'id,title,artist_title,date_display,image_id,is_public_domain,style_title,thumbnail,medium_display';

const res = await fetch(`https://api.artic.edu/api/v1/artworks?ids=${ids.join(',')}&fields=${fields}&limit=100`, { headers: HEADERS });
if (!res.ok) throw new Error(`Museum API answered ${res.status}`);
const byId = new Map((await res.json()).data.map((a) => [a.id, a]));

await mkdir(new URL('paintings/', root), { recursive: true });
await mkdir(new URL('data/', root), { recursive: true });

async function download(imageId, width, file) {
  const target = new URL(`paintings/${file}`, root);
  if (existsSync(target)) return 'kept';
  const r = await fetch(`https://www.artic.edu/iiif/2/${imageId}/full/${width},/0/default.jpg`, { headers: HEADERS });
  if (!r.ok) throw new Error(`Image ${file} answered ${r.status}`);
  const type = r.headers.get('content-type') || '';
  if (!type.startsWith('image/jpeg')) throw new Error(`Image ${file} came back as ${type}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  await writeFile(target, bytes);
  await new Promise((done) => setTimeout(done, 400));   // be gentle with the museum's server
  return `${Math.round(bytes.length / 1024)} KB`;
}

const out = [];
for (const pick of curation) {
  const art = byId.get(pick.aicId);
  if (!art) throw new Error(`No such artwork: ${pick.aicId}`);
  if (!art.is_public_domain) throw new Error(`Not public domain, remove it: ${art.title}`);
  const full = await download(art.image_id, FULL_WIDTH, `${art.id}.jpg`);
  const thumb = await download(art.image_id, THUMB_WIDTH, `${art.id}-thumb.jpg`);
  console.log(`${art.title} — ${art.artist_title}: full ${full}, thumbnail ${thumb}`);
  out.push({
    id: `aic-${art.id}`,
    title: art.title,
    artist: art.artist_title,
    date: art.date_display,
    medium: art.medium_display,
    style: art.style_title || null,
    credit: 'The Art Institute of Chicago',
    license: 'Public domain (CC0)',
    source: `https://www.artic.edu/artworks/${art.id}`,
    image: `paintings/${art.id}.jpg`,
    thumb: `paintings/${art.id}-thumb.jpg`,
    aspect: Number((art.thumbnail.width / art.thumbnail.height).toFixed(4)),
    mood: pick.mood,
    color: pick.color,
    subject: pick.subject,
    difficulty: pick.difficulty,
  });
}

await writeFile(new URL('data/paintings.json', root), JSON.stringify(out, null, 2) + '\n');
console.log(`\nWrote data/paintings.json with ${out.length} paintings.`);
