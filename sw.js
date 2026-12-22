/*
 * Service worker Project Manager — hanya untuk notifikasi browser (klik notifikasi → buka halaman).
 * Tidak menyimpan cache, jadi versi aplikasi selalu yang terbaru.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const href = e.notification.data?.href || '';
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = all.find((c) => c.url.startsWith(self.registration.scope));
      if (win) {
        await win.focus();
        if (href) win.postMessage({ type: 'open', href });
        return;
      }
      await self.clients.openWindow(self.registration.scope + (href ? '#' + href : ''));
    })()
  );
});
