# Underpaint

One masterpiece. One study. Every day. A practice companion that sits beside Procreate or Clip Studio Paint.

This is the milestone 1 prototype: a web app with 10 curated paintings, the five study views, a session timer and palette export. It has no server, no accounts and no build step. Everything a painter makes stays on their own device.

## Run it on this computer

```
node tools/serve.mjs
```

Then open http://localhost:5173. Node 18 or newer is enough; nothing needs installing.

## Put it on an iPad

The app is a folder of plain files. Upload the whole folder to any static host that serves HTTPS (GitHub Pages, Netlify, Cloudflare Pages), open the address in Safari, then Share > Add to Home Screen. The `tools` folder and this file are not needed on the host.

HTTPS matters: the share sheet and the clipboard only work on a secure address.

Open the **Setup** tab on the iPad first. It shows how the app was opened, whether the journal is safe, whether files can be sent to other apps, and runs a 20-second bell test. "Copy report" puts all of that on the clipboard.

## What is where

| Path | What it holds |
| --- | --- |
| `index.html`, `css/app.css` | The page and its look |
| `js/app.js` | Start-up and the screens' addresses |
| `js/study.js` | Today's painting: views, palette, session options |
| `js/session-screen.js`, `js/session.js` | The running session, the timer and the bell |
| `js/reveal.js` | The reveal, your study beside the original, sharing |
| `js/library.js`, `js/journal.js`, `js/setup.js` | The other three tabs |
| `js/imaging.js` | The picture maths: pixel blocks, simplified colors, values, palette |
| `js/palette-files.js` | Writes `.swatches` (Procreate) and `.aco` (Procreate, Clip Studio, Photoshop) |
| `js/export.js`, `js/share.js` | The "send to your painting app" sheet |
| `js/store.js` | The journal on the device, and its backup file |
| `data/paintings.json`, `paintings/` | The 10 paintings and their details |

## Add or change paintings

1. Edit `tools/curation.json`. Each entry is an Art Institute of Chicago artwork number plus four tags (mood, color, subject, difficulty 1 to 3). The order is the daily rotation.
2. Run `node tools/fetch-paintings.mjs`. It refuses any work the museum does not mark as public domain, downloads each image once into `paintings/`, and rewrites `data/paintings.json`.

## Known limits of the prototype

- The journal lives in the browser. In a Safari tab, Safari clears it after about a week without a visit. A Home Screen app keeps it, but starts with its own empty storage. The Journal tab's backup file covers both.
- A web page cannot ring at a set time while hidden. The optional bell plays one long silent track with a chime at the end, which pauses music from other apps. With the bell off the timer still keeps exact time.
- Sending a palette or reference goes through the share sheet or Files, then an import step in the painting app. The export sheet lists the steps.
- Fonts load from Google Fonts. There is no offline mode yet.
