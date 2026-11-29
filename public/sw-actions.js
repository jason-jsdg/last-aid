// Imported into the generated service worker. Routes taps on alarm
// notification buttons (Done / Skip / Snooze) back to the open app.
self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  const action = event.action || 'open';
  event.notification.close();
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      let client = all[0];
      if (client) {
        try {
          await client.focus();
        } catch (e) {
          /* ignore */
        }
      } else {
        client = await self.clients.openWindow('./');
      }
      if (client && data.raceId && action !== 'open') {
        client.postMessage({ type: 'alarm-action', action, raceId: data.raceId, key: data.key });
      }
    })(),
  );
});
