// Jot's service worker: keeps the app itself on the phone so it opens with no signal.
// The notes are kept by the app (IndexedDB), never here, and Dropbox's answers are never cached.
const CACHE = 'jot-shell-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-180.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/__dropbox/')) return;
  // The newest app when online; the kept copy when not. A page is always the app's one page.
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        // Only keep real answers (not Access's sign-in page, which comes as a redirect).
        if (r.ok && r.type === 'basic' && !r.redirected) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        return r;
      })
      .catch(() => caches.match(key).then((r) => r || Response.error())),
  );
});
