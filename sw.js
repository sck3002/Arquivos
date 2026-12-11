// Guarda só os arquivos do próprio app (para abrir rápido / offline).
// Fotos, vídeos e conversas nunca passam por aqui e nunca ficam salvos no aparelho.
const CACHE = 'notas-v1';
const BASE = ['./', 'index.html', 'app.css', 'config.js', 'app.js', 'cripto.js', 'notas.js',
  'nuvem.js', 'midia.js', 'manifest.webmanifest', 'icone-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // rede primeiro (sempre a versão mais nova); cache só se estiver sem internet
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});
