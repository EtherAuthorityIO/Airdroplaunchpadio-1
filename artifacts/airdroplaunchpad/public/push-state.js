/* Shared, origin-scoped state for the page and the classic service worker. */
(function (scope) {
  function database() {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open('airdrop-browser-push', 1);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences');
        if (!db.objectStoreNames.contains('deliveries')) db.createObjectStore('deliveries', { keyPath: 'id' });
      };
      request.onerror = function () { reject(request.error || new Error('Browser storage is unavailable.')); };
      request.onsuccess = function () { resolve(request.result); };
    });
  }
  async function readPreference() {
    var db = await database();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('preferences', 'readonly'), req = tx.objectStore('preferences').get('device');
      var result;
      req.onsuccess = function () { result = req.result || { enabled: false }; };
      tx.oncomplete = function () { db.close(); resolve(result); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }
  async function writePreference(value) {
    var db = await database();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('preferences', 'readwrite');
      tx.objectStore('preferences').put(value, 'device');
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }
  async function claimDelivery(id) {
    var db = await database();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('deliveries', 'readwrite'), store = tx.objectStore('deliveries');
      var request = store.get(id), fresh = false;
      request.onsuccess = function () {
        if (!request.result) { fresh = true; store.put({ id: id, at: Date.now() }); }
      };
      // Bounded retention: payload expiry separately rejects old replays.
      var cursor = store.openCursor();
      cursor.onsuccess = function () {
        var value = cursor.result;
        if (value) { if (value.value.at < Date.now() - 60 * 86400000) value.delete(); value.continue(); }
      };
      tx.oncomplete = function () { db.close(); resolve(fresh); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }
  async function replacePreference(expected, value) {
    var db = await database();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('preferences', 'readwrite'), store = tx.objectStore('preferences'), request = store.get('device'), replaced = false;
      request.onsuccess = function () {
        var current = request.result || { enabled: false };
        if (current.enabled === expected.enabled && current.id === expected.id && current.managementToken === expected.managementToken) {
          replaced = true; store.put(value, 'device');
        }
      };
      tx.oncomplete = function () { db.close(); resolve(replaced); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }
  scope.AirdropPushState = { readPreference: readPreference, writePreference: writePreference, replacePreference: replacePreference, claimDelivery: claimDelivery };
})(self);
