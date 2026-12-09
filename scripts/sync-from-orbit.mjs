#!/usr/bin/env node
// Copies the clickable prototype from the Orbit repo into site/index.html.
//
// Orbit is the source of truth: prototypes/demo/orbit-demo.html there is a page fragment
// (built for a sandbox that adds the <html>/<head> wrapper itself). This script wraps it in
// a full HTML document and points Leaflet at the copy vendored in site/vendor, so the
// demo site has no runtime dependency on a CDN.
//
//   node scripts/sync-from-orbit.mjs [path/to/Orbit/prototypes/demo/orbit-demo.html]
//
// Default source path assumes Orbit is checked out next to this repo (../Orbit).

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] ?? resolve(root, '../Orbit/prototypes/demo/orbit-demo.html'));
const out = resolve(root, 'site/index.html');

let page = readFileSync(src, 'utf8');

const fail = (msg) => { console.error(`sync-from-orbit: ${msg}`); process.exit(1); };

// Lift the <title> into <head>; drop sandbox-only meta tags.
const title = page.match(/<title>([^<]*)<\/title>\s*/);
if (!title) fail(`no <title> found in ${src}`);
page = page.replace(title[0], '').replace(/<meta name="[a-z]+:[^"]*"[^>]*>\s*/g, '');

// Head-level tags (font links + inlined styles) are everything before the app root.
const split = page.indexOf('<div id="app">');
if (split < 0) fail('no <div id="app"> found');
const headPart = page.slice(0, split).trim();
let bodyPart = page.slice(split).trim();

const cdn = /<script src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/leaflet\/1\.9\.4\/leaflet\.js"><\/script>/;
if (!cdn.test(bodyPart)) fail('expected the Leaflet 1.9.4 cdnjs <script> tag; update the vendored copy and this script');
bodyPart = bodyPart.replace(cdn, '<script src="vendor/leaflet/leaflet.js"></script>');

const html = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Orbit Demo</title>
<meta name="description" content="Clickable demonstration of the Orbit referral and case management platform. All people, places and references are fictional.">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<style>html, body { margin: 0; }
/* The prototype's .form sets display:grid, which beats the UA stylesheet's [hidden] rule, so
   behaviour-dependent sections (Communication, Approach) would show before a type is chosen.
   The artifact sandbox's own reset covers this; standing alone, the wrapper has to. */
[hidden] { display: none !important; }</style>
${headPart}
</head>
<body>
${bodyPart}
</body>
</html>
`;

writeFileSync(out, html);
console.log(`Wrote ${out} from ${src} (${(html.length / 1024).toFixed(0)} KB)`);
