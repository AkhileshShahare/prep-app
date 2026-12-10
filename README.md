# Prep

A small offline web app that plans short study sessions (revision cards, DSA problems, JavaScript refresher) with spaced repetition.
Plain JavaScript, no build step. Data stays on your device and optionally syncs to a private GitHub repo.

## Run locally
    node tools/serve.mjs     # http://localhost:8099/
    npm test

## Release
Bump `VERSION` in `sw.js` on every release so installed copies show the "Update" banner.

## Content
`tools/gen-dsa.mjs` and `tools/gen-js.mjs` generate the card packs in `content/`.
