// Versioned offline cache. A new version is installed in the background and only
// activates when the user taps "Update" in the app (no silent skipWaiting).
const VERSION = 'v2';
const CACHE = 'prep-' + VERSION;
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/ui.js', 'js/dates.js', 'js/sm2.js', 'js/events.js', 'js/state.js', 'js/planner.js', 'js/progress.js', 'js/ics.js', 'js/store.js', 'js/sync.js',
  'content/problems.json', 'content/dsa-cards.json', 'content/js-pack1.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS))); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('prep-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // GitHub API calls are never cached
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
