// IndexedDB storage: events (append-only log) and kv (device id, sync config, flags).
const DB_NAME = 'prep-app';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export async function allEvents() { return tx('events', 'readonly', (s) => wrap(s.getAll())); }
export async function putEvents(list) {
  if (!list.length) return;
  await tx('events', 'readwrite', (s) => { for (const e of list) s.put(e); });
}
export async function getKv(key) { return tx('kv', 'readonly', (s) => wrap(s.get(key))); }
export async function setKv(key, value) { return tx('kv', 'readwrite', (s) => { s.put(value, key); }); }

export async function getDeviceId() {
  let id = await getKv('deviceId');
  if (!id) {
    id = 'd' + Math.random().toString(36).slice(2, 8);
    await setKv('deviceId', id);
  }
  return id;
}

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { /* ignore */ }
  return false;
}
