import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('service worker precache list only references files that exist, and covers all js and content', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const m = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  const list = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).filter((p) => p !== './');
  for (const p of list) assert.ok(fs.existsSync(new URL('../' + p, import.meta.url)), 'missing ' + p);
  for (const dir of ['js', 'content']) {
    for (const f of fs.readdirSync(new URL('../' + dir + '/', import.meta.url))) assert.ok(list.includes(`${dir}/${f}`), `${dir}/${f} not precached`);
  }
});
