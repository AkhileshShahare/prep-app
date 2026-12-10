// GitHub sync. Events are sharded by month in the private data repo: events/YYYY-MM.json.
// Merge = union by event id, so two devices can never overwrite each other's reviews.
import { mergeEvents, shardKey } from './events.js';

const API = 'https://api.github.com';

export class SyncError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

async function httpError(res) {
  let detail = '';
  try { detail = (await res.json()).message || ''; } catch { /* no body */ }
  return new SyncError('http', `GitHub returned ${res.status}${detail ? ': ' + detail : ''}`);
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function gh(cfg, path, opts = {}) {
  const url = `${API}/repos/${cfg.owner}/${cfg.repo}${path ? '/' + path : ''}`;
  try {
    return await fetch(url, {
      ...opts,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.headers || {}),
      },
    });
  } catch (e) {
    throw new SyncError('network', 'Could not reach api.github.com (' + (e.message || 'network error') + '). A work network, proxy or browser extension may be blocking it. Open the browser console for details.');
  }
}



async function readShard(cfg, month) {
  const res = await gh(cfg, `contents/events/${month}.json`);
  if (res.status === 404) return { events: [], sha: null };
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'Token rejected or expired. Create a new token in Settings.');
  if (!res.ok) throw await httpError(res);
  const j = await res.json();
  return { events: JSON.parse(b64decode(j.content)), sha: j.sha };
}

async function writeShard(cfg, month, events, sha) {
  const body = { message: `sync ${month}`, content: b64encode(JSON.stringify(events)) };
  if (sha) body.sha = sha;
  const res = await gh(cfg, `contents/events/${month}.json`, { method: 'PUT', body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'Token rejected or expired. Create a new token in Settings.');
  if (!res.ok) throw await httpError(res);
  return { conflict: false };
}

async function listMonths(cfg) {
  const res = await gh(cfg, 'contents/events');
  if (res.status === 404) return [];
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'Token rejected or expired. Create a new token in Settings.');
  if (!res.ok) throw await httpError(res);
  const j = await res.json();
  return j.filter((f) => /^\d{4}-\d{2}\.json$/.test(f.name)).map((f) => f.name.slice(0, 7));
}

// Returns the merged event list; caller stores it locally.
export async function sync(cfg, localEvents) {
  const byMonth = new Map();
  for (const e of localEvents) {
    const k = shardKey(e);
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k).push(e);
  }
  const remoteMonths = await listMonths(cfg);
  const months = [...new Set([...byMonth.keys(), ...remoteMonths])].sort();
  let merged = [];
  let pushed = 0;
  let pulled = 0;
  for (const month of months) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await readShard(cfg, month);
      const local = byMonth.get(month) || [];
      const union = mergeEvents(remote.events, local);
      const remoteIds = new Set(remote.events.map((e) => e.id));
      const localIds = new Set(local.map((e) => e.id));
      const needPush = union.some((e) => !remoteIds.has(e.id));
      const newForLocal = union.filter((e) => !localIds.has(e.id)).length;
      if (!needPush) { merged = merged.concat(union); pulled += newForLocal; break; }
      const r = await writeShard(cfg, month, union, remote.sha);
      if (!r.conflict) {
        merged = merged.concat(union);
        pushed += union.filter((e) => !remoteIds.has(e.id)).length;
        pulled += newForLocal;
        break;
      }
      if (attempt === 3) throw new SyncError('conflict', 'Could not sync after several retries. Try again.');
    }
  }
  return { events: merged, pushed, pulled };
}

export async function testConnection(cfg) {
  const res = await gh(cfg, '');
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'Token rejected.');
  if (res.status === 404) throw new SyncError('notfound', 'Repo not found. Check the owner and repo name and the token scope.');
  if (!res.ok) throw await httpError(res);
  const j = await res.json();
  if (!j.private) throw new SyncError('public', 'This repo is public. Use a private repo for your data.');
  return true;
}
