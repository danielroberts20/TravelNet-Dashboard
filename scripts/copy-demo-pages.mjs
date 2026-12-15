// Part of `npm run build:demo`: copies the static demo-only pages into the demo output.
// The real build never runs this, so the real Dashboard never contains them.
import { cpSync, existsSync, mkdirSync } from 'node:fs'

const OUT = 'dist-demo'
if (!existsSync(OUT)) throw new Error(`${OUT} not found: run the vite build first`)
for (const f of ['index.html', 'app.css', 'app.js', 'shim.js']) cpSync(`demo/watchdog/${f}`, `${OUT}/watchdog/${f}`)
console.log(`Copied the Watchdog demo page (index.html, app.css, app.js, shim.js) -> ${OUT}/watchdog/`)
// The pages host has no Flask routes, so the install manifest and its icon are plain files here.
cpSync('demo/pages/manifest.json', `${OUT}/manifest.json`)
mkdirSync(`${OUT}/static`, { recursive: true })
cpSync('static/icon-v2.png', `${OUT}/static/icon-v2.png`)
console.log(`Copied manifest.json and static/icon-v2.png -> ${OUT}`)
