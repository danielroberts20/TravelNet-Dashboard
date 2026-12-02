// Part of `npm run build:demo`: copies the static demo-only pages into the demo output.
// The real build never runs this, so the real Dashboard never contains them.
import { cpSync, existsSync } from 'node:fs'

const OUT = 'dist-demo'
if (!existsSync(OUT)) throw new Error(`${OUT} not found: run the vite build first`)
cpSync('demo/watchdog/index.html', `${OUT}/watchdog/index.html`)
console.log(`Copied demo/watchdog/index.html -> ${OUT}/watchdog/index.html`)
