// Change VERSION whenever you upload new files, so phones pick up the update.
const VERSION = 'fmp-v11';
const CORE = ['./', './index.html', './css/app.css', './manifest.webmanifest', './js/app.js', './js/pages.js', './js/forms.js', './js/ui.js', './js/store.js', './js/db.js', './js/ledger.js', './js/stocklist.js', './js/hisaab.js', './js/lock.js', './js/history.js', './icons/icon-192.png', './icons/icon-512.png'];
const LIBS = ['https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js', 'https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(async c => {
  await c.addAll(CORE);
  await Promise.allSettled(LIBS.map(u => c.add(u))); // app still works if the CDN is unreachable
  await self.skipWaiting();
})));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('fmp-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  })));
});
