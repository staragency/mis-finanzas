/* Modo sin conexión: guarda los archivos de la app en el iPhone. Los datos NO pasan por aquí (viven en IndexedDB).
 * VERSION la escribe pruebas/version.py a partir del contenido: ejecútalo tras cambiar cualquier archivo, o los iPhone
 * que ya la tienen instalada seguirán con la versión anterior. */
const VERSION = 'd92ed62af39c';
const CACHE = 'mis-finanzas-' + VERSION;
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/db.js', 'js/fondo.js', 'js/app.js', 'js/copias.js', 'js/inicio.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ARCHIVOS.map(a => new Request(a, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('mis-finanzas-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
/* Primero lo guardado (abre al instante y sin internet); una versión nueva se instala por detrás y entra al volver a abrir. */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, {ignoreSearch: true});
    return hit || fetch(e.request);
  }));
});
