/* Spotlight 5 — offline cache */
const CACHE = 'sp5-v135';
const ASSETS = [
  './',
  'index.html',
  'css/styles.css?v=117',
  'css/features.css?v=115',
  'css/game-arena.css',
  'css/teacher-cabinet.css?v=128',
  'js/data-1.js',
  'js/data-2.js',
  'js/data-3.js',
  'js/data-reading.js',
  'js/data-theory.js',
  'js/data-lessons.js',
  'js/data-final-test.js',
  'js/data-grammar-practice-final.js',
  'js/data-mini-games.js',
  'js/data-reading-extra.js',
  'js/data-module-tests.js',
  'js/data-writing-rework.js',
  'js/data-study-tips.js',
  'js/extras-1.js',
  'js/extras-2.js',
  'js/extras-3.js',
  'js/data-texts-rework.js',
  'js/data-grammar-rework.js',
  'js/data-grammar-rework-2.js',
  'js/game-arena.js',
  'js/app.js?v=129',
  'js/vpr-review.js?v=2',
  'js/vpr-trainer.js?v=135',
  'css/vpr-trainer.css?v=135',
  'js/features.js?v=130',
  'js/supabase-config.js',
  'js/analytics.js?v=127',
  'js/student-bootstrap.js?v=113',
  'js/student.js?v=127',
  'js/student-admin.js?v=124',
  'js/class-drills.js?v=126',
  'js/teacher-stats.js?v=129',
  'manifest.webmanifest',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/favicon.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await cache.addAll(ASSETS);
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('sp5-v') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (error) {
        return (await (await caches.open(CACHE)).match('index.html')) || (await (await caches.open(CACHE)).match(req)) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await (await caches.open(CACHE)).match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (error) {
      return Response.error();
    }
  })());
});
