/* No fetch interception or page caching: existing authenticated routes remain unchanged. */
importScripts('./push-state.js');
self.addEventListener('install', function (event) { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });
function destination(value) {
  try {
    var url = new URL(value || '/', self.location.origin);
    if (!url.username && !url.password && (url.protocol === 'https:' || url.origin === self.location.origin)) return url.href;
  } catch (_) {}
  return self.location.origin + '/';
}
async function receipt(data, type) {
  if (!data.deliveryId || !data.token) return;
  await fetch('/api/browser-push/receipts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
    body: JSON.stringify({ deliveryId: data.deliveryId, token: data.token, type: type }),
  }).catch(function () { /* Receipt counters are best-effort, never assumed successful. */ });
}
async function displayPush(event) {
  var data;
  try { data = event.data.json(); } catch (_) { return; }
  if (!data || typeof data.title !== 'string' || typeof data.body !== 'string'
    || !/^[0-9a-f-]{36}$/i.test(data.deliveryId || '') || !Number.isFinite(Date.parse(data.expiresAt))
    || Date.parse(data.expiresAt) < Date.now()) return;
  var preference = await self.AirdropPushState.readPreference();
  if (!preference.enabled || !(await self.AirdropPushState.claimDelivery(data.deliveryId))) return;
  var icon = new URL(data.icon || '/brand/icon-192.png', self.location.origin);
  if (icon.origin !== self.location.origin) return;
  var options = {
    body: data.body, icon: icon.href, badge: self.location.origin + '/brand/favicon-32.png',
    tag: 'airdrop-push-' + data.deliveryId, renotify: false,
    data: { deliveryId: data.deliveryId, token: data.token, destinationUrl: destination(data.destinationUrl) },
  };
  if (data.image) {
    var image = new URL(data.image, self.location.origin);
    if (image.origin === self.location.origin) options.image = image.href;
  }
  await self.registration.showNotification(data.title, options);
  await receipt(data, 'display_requested');
}
self.addEventListener('push', function (event) { event.waitUntil(displayPush(event)); });
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var data = event.notification.data || {};
  event.waitUntil(Promise.all([
    self.clients.openWindow(destination(data.destinationUrl)),
    receipt(data, 'clicked'),
  ]));
});
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil((async function () {
    var preference = await self.AirdropPushState.readPreference();
    if (!preference.enabled) return;
    var response = await fetch('/api/browser-push/config');
    if (!response.ok) return;
    var config = await response.json();
    if (!config.enabled || !config.publicKey) return;
    var raw = atob(config.publicKey.replace(/-/g, '+').replace(/_/g, '/'));
    var key = Uint8Array.from(raw, function (c) { return c.charCodeAt(0); });
    // Renewal must never cause a permission prompt after permission was reset.
    if (await self.registration.pushManager.permissionState({ userVisibleOnly: true, applicationServerKey: key }) !== 'granted') return;
    var subscription = event.newSubscription || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    if (!(await self.AirdropPushState.readPreference()).enabled) { await subscription.unsubscribe(); return; }
    var saved = await fetch('/api/browser-push/subscriptions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ subscription: subscription.toJSON(), previousSubscriptionId: preference.id, managementToken: preference.managementToken }),
    });
    if (!saved.ok) return;
    var value = await saved.json();
    var replaced = await self.AirdropPushState.replacePreference(preference, { enabled: true, id: value.id, managementToken: value.managementToken });
    if (!replaced) {
      var current = await self.AirdropPushState.readPreference();
      if (!current.enabled) {
        var disabled = await fetch('/api/browser-push/subscriptions/' + encodeURIComponent(value.id), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
          body: JSON.stringify({ managementToken: value.managementToken, active: false }),
        }).catch(function () { return { ok: false }; });
        await self.AirdropPushState.replacePreference(current, { enabled: false, id: value.id, managementToken: value.managementToken, cleanupPending: !disabled.ok });
        await subscription.unsubscribe();
      }
    }
  })().catch(function () { /* Reconnection status is checked and shown on the next page visit. */ }));
});
