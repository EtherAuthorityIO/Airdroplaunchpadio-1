import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../../airdroplaunchpad/public/push-sw.js", import.meta.url), "utf8");
function worker(enabled = true) {
  const handlers = new Map<string, (event: unknown) => void>(), shown: unknown[] = [], opened: string[] = [], receipts: string[] = [], seen = new Set<string>();
  let permission = "granted", subscribed = 0, currentPreference = { enabled, id: "old-device", managementToken: "old-capability" };
  const self = {
    location: { origin: "https://push.example.invalid" },
    AirdropPushState: { readPreference: async () => currentPreference, claimDelivery: async (id: string) => { if (seen.has(id)) return false; seen.add(id); return true; },
      replacePreference: async (expected: typeof currentPreference, value: typeof currentPreference) => {
        if (JSON.stringify(expected) !== JSON.stringify(currentPreference)) return false; currentPreference = value; return true;
      } },
    addEventListener: (name: string, cb: (e: unknown) => void) => handlers.set(name, cb),
    registration: { showNotification: async (title: unknown, options: unknown) => { shown.push({ title, options }); },
      pushManager: { permissionState: async () => permission, subscribe: async () => { subscribed++; return { toJSON: () => ({}), unsubscribe: async () => true }; } } },
    clients: { openWindow: async (url: string) => { opened.push(url); } },
  };
  const context = vm.createContext({
    self, importScripts() {}, URL, Date, JSON, Number, Promise, Uint8Array, atob, encodeURIComponent,
    fetch: async (url: string, init?: { body: string }) => {
      if (url.endsWith("/config")) return { ok: true, json: async () => ({ enabled: true, publicKey: "B" + "A".repeat(86) }) };
      if (url.endsWith("/receipts")) receipts.push(JSON.parse(init!.body).type);
      return { ok: true, json: async () => ({ id: "renewed-device", managementToken: "renewed-capability" }) };
    },
  });
  vm.runInContext(script, context);
  async function dispatch(name: string, event: Record<string, unknown>) {
    let promise: Promise<unknown> | undefined;
    handlers.get(name)!({ ...event, waitUntil: (value: Promise<unknown>) => { promise = value; } });
    await promise;
  }
  return { dispatch, shown, opened, receipts, denyPermission: () => { permission = "denied"; }, subscriptionCount: () => subscribed };
}
const message = () => ({
  deliveryId: "11111111-1111-4111-8111-111111111111", title: "Announcement", body: "Real configured content", token: "test-only-receipt",
  destinationUrl: "/blog", icon: "/brand/icon-192.png", expiresAt: new Date(Date.now() + 60_000).toISOString(),
});
test("service worker deduplicates notifications and records only successful display requests", async () => {
  const w = worker(), payload = message();
  await Promise.all([w.dispatch("push", { data: { json: () => payload } }), w.dispatch("push", { data: { json: () => payload } })]);
  assert.equal(w.shown.length, 1); assert.deepEqual(w.receipts, ["display_requested"]);
  const data = (w.shown[0] as { options: { data: unknown } }).options.data;
  await w.dispatch("notificationclick", { notification: { data, close() {} } });
  assert.deepEqual(w.opened, ["https://push.example.invalid/blog"]);
  assert.deepEqual(w.receipts, ["display_requested", "clicked"]);
});
test("service worker suppresses locally disabled, expired and malformed payloads", async () => {
  const disabled = worker(false);
  await disabled.dispatch("push", { data: { json: message } }); assert.equal(disabled.shown.length, 0);
  const w = worker();
  await w.dispatch("push", { data: { json: () => ({ ...message(), expiresAt: new Date(0).toISOString() }) } });
  await w.dispatch("push", { data: { json: () => { throw new Error("Malformed"); } } });
  assert.equal(w.shown.length, 0); assert.equal(w.receipts.length, 0);
});
test("notification clicks cannot open script, data or insecure cross-origin destinations", async () => {
  const w = worker();
  for (const destinationUrl of ["javascript:alert(1)", "data:text/html,hi", "http://evil.invalid/"]) await w.dispatch("notificationclick", { notification: { data: { destinationUrl }, close() {} } });
  assert.equal(w.opened.every((url) => url === "https://push.example.invalid/"), true);
  await w.dispatch("notificationclick", { notification: { data: { destinationUrl: "https://example.org/announcement" }, close() {} } });
  assert.equal(w.opened.at(-1), "https://example.org/announcement");
});
test("subscription renewal never subscribes when permission was reset or this browser opted out", async () => {
  const denied = worker(); denied.denyPermission();
  await denied.dispatch("pushsubscriptionchange", {});
  assert.equal(denied.subscriptionCount(), 0);
  const disabled = worker(false);
  await disabled.dispatch("pushsubscriptionchange", {});
  assert.equal(disabled.subscriptionCount(), 0);
  const granted = worker();
  await granted.dispatch("pushsubscriptionchange", {});
  assert.equal(granted.subscriptionCount(), 1);
});
