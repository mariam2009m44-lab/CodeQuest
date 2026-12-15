#!/usr/bin/env node
// Rebuilds the icon font and its stylesheets from the icons this site actually uses.
//
// Run it after adding a page, a script or a stylesheet that names an icon class the site
// did not use before:
//
//   node scripts/build-icon-subset.mjs
//
// It reads every page, script, stylesheet and JSON file in the repo, collects the `ri-*`
// class names, keeps only those, and rewrites:
//   assets/vendor/remixicon/remixicon-site.woff2   (the font the pages load)
//   assets/vendor/remixicon/remixicon.css          (the stylesheet some pages link directly)
//   css/codequest-icons.css                        (the site's icon stylesheet)
//
// Icon classes built from a variable (for example `'ri-' + name`) cannot be found by
// reading the files. If a page ever builds one, add the name to EXTRA below.
//
// The font is subset with fontTools, so `pip install fonttools brotli` must be available.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const EXTRA = []; // names built in code, e.g. 'ri-vip-diamond-fill'
const SKIP_DIRS = new Set(['.git', 'node_modules', 'cloudflare-worker', 'functions', 'admin-portal/node_modules']);

const ICON_RULE = /^\.(ri-[a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-fA-F]+)";\s*\}\s*$/;
const ICON_TOKEN = /\bri-[a-z0-9]+(?:-[a-z0-9]+)*\b/g;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);
const codepoints = new Map();
for (const file of files) {
  if (extname(file) !== '.css') continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(ICON_RULE);
    if (m) codepoints.set(m[1], m[2]);
  }
}

const used = new Set(EXTRA);
for (const file of files) {
  if (!['.html', '.js', '.mjs', '.json', '.css'].includes(extname(file))) continue;
  if (file.includes('/assets/vendor/remixicon/')) continue; // the full icon set itself
  if (file.endsWith('/css/codequest-icons.css')) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(ICON_TOKEN)) used.add(m[0]);
}

const keep = [...used].filter((name) => codepoints.has(name)).sort();
const unknown = [...used].filter((name) => !codepoints.has(name) && /^ri-[a-z]+-[a-z]/.test(name));
if (unknown.length) console.warn('Not in the icon set (ignored):', unknown.join(', '));

for (const rel of ['css/codequest-icons.css', 'assets/vendor/remixicon/remixicon.css']) {
  const path = join(ROOT, rel);
  if (!existsSync(path)) continue;
  const kept = [];
  let dropped = 0;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(ICON_RULE);
    if (!m) { kept.push(line); continue; }
    if (used.has(m[1])) kept.push(line); else dropped++;
  }
  writeFileSync(path, kept.join('\n'));
  console.log(`${rel}: kept ${keep.length} icon rules, dropped ${dropped}`);
}

const unicodes = keep.map((name) => 'U+' + codepoints.get(name).toUpperCase()).join(',');
execFileSync('python3', ['-m', 'fontTools.subset', join(ROOT, 'assets/vendor/remixicon/remixicon.woff2'),
  `--unicodes=${unicodes}`, '--flavor=woff2', '--layout-features=*', '--no-hinting', '--desubroutinize',
  '--output-file=' + join(ROOT, 'assets/vendor/remixicon/remixicon-site.woff2')], { stdio: 'inherit' });
console.log(`icons used: ${keep.length}`);
