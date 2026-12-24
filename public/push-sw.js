/* eslint-disable no-undef */
// Web Push handler imported into the VitePWA Service Worker (sw.js)
// Handles Firebase Cloud Messaging Web Push payloads without extra SDK imports.

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    try {
      payload = { data: { body: event.data.text() } };
    } catch {
      payload = {};
    }
  }

  const data = payload.data || {};
  const notification = payload.notification || {};

  const title =
    data.title || notification.title || 'Escala SATEC';
  const body =
    data.body || notification.body || 'Você tem um novo aviso na Escala SATEC.';
  const url = data.url || '/';
  const tag = data.tag || 'escala-satec-notice';

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    data: {
      url,
      tab: data.tab || '',
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clients) => {
          for (const client of clients) {
            if (client.visibilityState === 'visible') {
              client.postMessage({
                type: 'PUSH_RECEIVED',
                payload: { title, body, url, tab: data.tab || '' },
              });
            }
          }
        })
        .catch(() => {}),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/';
  const targetTab =
    (event.notification.data && event.notification.data.tab) || '';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        const resolvedUrl = new URL(targetUrl, self.location.origin).href;

        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            if (targetTab) {
              client.postMessage({
                type: 'NOTIFICATION_NAVIGATE',
                tab: targetTab,
              });
            }
            if ('focus' in client) {
              return client.focus();
            }
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(resolvedUrl);
        }
        return undefined;
      })
  );
});
