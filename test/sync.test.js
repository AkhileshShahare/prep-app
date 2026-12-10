import test from 'node:test';
import assert from 'node:assert/strict';
import { sync, testConnection, SyncError } from '../js/sync.js';
import { makeEvent } from '../js/events.js';

// Minimal in-memory fake of the GitHub contents API.
function fakeGithub({ isPrivate = true, failFirstPuts = 0, networkDown = false } = {}) {
  const files = new Map(); // path -> {content(b64), sha}
  const calls = [];
  let shaCounter = 0;
  let puts = 0;
  const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET' });
    if (networkDown) throw new TypeError('Failed to fetch');
    const m = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+?)(?:\/(.*))?$/);
    assert.ok(m, 'unexpected url ' + url);
    assert.ok(!url.endsWith('/'), 'URL must not end with a slash: ' + url);
    const path = m[3];
    if (!path) return json(200, { private: isPrivate });
    if (path === 'contents/events') {
      const list = [...files.keys()].filter((p) => p.startsWith('events/')).map((p) => ({ name: p.slice(7) }));
      return list.length ? json(200, list) : json(404, { message: 'Not Found' });
    }
    const fp = path.replace(/^contents\//, '');
    if ((opts.method || 'GET') === 'GET') {
      const f = files.get(fp);
      return f ? json(200, { content: f.content, sha: f.sha }) : json(404, { message: 'Not Found' });
    }
    puts += 1;
    const body = JSON.parse(opts.body);
    if (puts <= failFirstPuts) return json(409, { message: 'conflict' });
    const cur = files.get(fp);
    if (cur && body.sha !== cur.sha) return json(409, { message: 'sha mismatch' });
    files.set(fp, { content: body.content, sha: 's' + ++shaCounter });
    return json(200, {});
  };
  return { files, calls };
}

const cfg = { owner: 'o', repo: 'r', token: 't' };
const ev = (dev, n, day = '2026-12-10') => makeEvent(dev, day, { t: 'skip', key: 'k' + n }, 1000 + n);

test('sync: first push creates the shard, second device pulls it, nothing is lost', async () => {
  const gh = fakeGithub();
  const a = [ev('a', 1), ev('a', 2)];
  const r1 = await sync(cfg, a);
  assert.equal(r1.pushed, 2);
  assert.ok(gh.files.has('events/2026-12.json'));
  const b = [ev('b', 3)];
  const r2 = await sync(cfg, b);
  assert.equal(r2.events.length, 3);
  assert.equal(r2.pulled, 2);
  const r3 = await sync(cfg, r2.events);
  assert.equal(r3.pushed, 0);
  assert.equal(r3.events.length, 3);
});

test('sync: events from different months go to different shards', async () => {
  const gh = fakeGithub();
  await sync(cfg, [ev('a', 1, '2026-11-30'), ev('a', 2, '2026-12-01')]);
  assert.deepEqual([...gh.files.keys()].sort(), ['events/2026-11.json', 'events/2026-12.json']);
});

test('sync: retries after a 409 conflict', async () => {
  fakeGithub({ failFirstPuts: 2 });
  const r = await sync(cfg, [ev('a', 1)]);
  assert.equal(r.pushed, 1);
});

test('sync: gives up with a clear error after repeated conflicts', async () => {
  fakeGithub({ failFirstPuts: 99 });
  await assert.rejects(sync(cfg, [ev('a', 1)]), (e) => e instanceof SyncError && e.kind === 'conflict');
});

test('testConnection: uses a URL without a trailing slash and rejects public repos', async () => {
  fakeGithub();
  assert.equal(await testConnection(cfg), true);
  fakeGithub({ isPrivate: false });
  await assert.rejects(testConnection(cfg), (e) => e.kind === 'public');
});

test('network failure gives a readable message', async () => {
  fakeGithub({ networkDown: true });
  await assert.rejects(testConnection(cfg), (e) => e.kind === 'network' && /api\.github\.com/.test(e.message));
});
