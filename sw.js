/* Guarda la app en el dispositivo para que abra sin cobertura */
var CACHE = 'instelec-tecnico-v1';
var BASICO = [
  './', 'index.html', 'app.css', 'app.js', 'config.js', 'firebase-config.js', 'manifest.json',
  'icon-192.png', 'icon-512.png',
  'https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth-compat.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(BASICO); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Archivos de la app: se sirven desde el dispositivo y se actualizan por detrás cuando hay cobertura.
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.method !== 'GET') return;
  var url = new URL(r.url);
  var propio = url.origin === location.origin || url.hostname === 'www.gstatic.com';
  if (!propio) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(r, { ignoreSearch: url.origin === location.origin }).then(function (guardado) {
      var red = fetch(r).then(function (resp) {
        if (resp && resp.ok) c.put(r, resp.clone());
        return resp;
      }).catch(function () { return guardado; });
      return guardado || red;
    });
  }));
});
