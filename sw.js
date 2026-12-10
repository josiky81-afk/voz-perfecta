// La app de voz se ha retirado. Este service worker borra su caché y se da de baja.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('voz-perfecta')).map(k => caches.delete(k)));
    await self.registration.unregister();
  })());
});
