// Qotta — service worker mínimo (instalação PWA).
// Nesta fase não há cache offline: o worker só existe para o navegador
// considerar o app instalável e repassa tudo para a rede.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
